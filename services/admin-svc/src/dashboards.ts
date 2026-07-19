/**
 * admin-svc/dashboards — Dashboard definitions API (§9.6 FR-VIZ-030/031, D1-2).
 * Native dashboard builder persistence: 5 Port Pack templates are seeded
 * (seed-platform.ts); user dashboards are created from scratch or by copying a
 * template. Widget arrays replace wholesale on PATCH (DTO-whitelisted, OWASP
 * API-3). Also serves widget "sources": corridor LOS rows sampled from the
 * deterministic telemetry engine, and broker-topic stats for Platform Health.
 */

import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import type { DashboardDef, DashboardWidget, DataMode, WidgetKind } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

const WIDGET_KINDS: WidgetKind[] = ['kpi', 'timeseries', 'gauge', 'table', 'map-mini', 'scene-mini', 'alert-list', 'markdown', 'iframe'];
const DATA_MODES: DataMode[] = ['LIVE', 'CACHED', 'SIMULATED'];
const AGGS = ['raw', 'avg', 'min', 'max', 'sum'] as const;

/** DTO whitelist for a widget — never spread client JSON into the store (OWASP API-3). */
function sanitizeWidget(w: Partial<DashboardWidget>, idx: number): DashboardWidget | null {
  if (!w || typeof w !== 'object') return null;
  const kind = WIDGET_KINDS.includes(w.kind as WidgetKind) ? (w.kind as WidgetKind) : null;
  if (!kind) return null;
  const g = w.grid ?? { x: 0, y: idx, w: 1, h: 1 };
  const num = (v: unknown, fb: number, max: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : fb;
  const out: DashboardWidget = {
    widget_id: typeof w.widget_id === 'string' && w.widget_id ? w.widget_id.slice(0, 40) : `w-${ulid().toLowerCase().slice(-8)}`,
    kind,
    title: typeof w.title === 'string' && w.title.trim() ? w.title.trim().slice(0, 120) : `Widget ${idx + 1}`,
    grid: { x: num(g.x, 0, 3), y: num(g.y, idx, 200), w: Math.max(1, num(g.w, 1, 4)), h: Math.max(1, num(g.h, 1, 8)) },
    data_mode: DATA_MODES.includes(w.data_mode as DataMode) ? (w.data_mode as DataMode) : 'SIMULATED',
  };
  if (w.binding && typeof w.binding === 'object') {
    const b = w.binding as NonNullable<DashboardWidget['binding']>;
    out.binding = {
      ...(typeof b.entity_id === 'string' ? { entity_id: b.entity_id.slice(0, 64) } : {}),
      ...(Array.isArray(b.entity_ids) ? { entity_ids: b.entity_ids.filter((x): x is string => typeof x === 'string').slice(0, 24) } : {}),
      ...(typeof b.channel === 'string' ? { channel: b.channel.slice(0, 64) } : {}),
      ...(b.agg && (AGGS as readonly string[]).includes(b.agg) ? { agg: b.agg } : {}),
      ...(typeof b.window_s === 'number' && Number.isFinite(b.window_s) ? { window_s: Math.max(60, Math.min(7 * 86400, Math.round(b.window_s))) } : {}),
    };
  }
  if (w.options && typeof w.options === 'object' && !Array.isArray(w.options)) out.options = w.options as Record<string, unknown>;
  return out;
}

export async function registerDashboards(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const notFound = (reply: { code(n: number): { send(b: unknown): unknown } }, id: string) =>
    reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `dashboard ${id} not found` });

  // ---------- widget sources (must register before /:id so static segments win) ----------

  // Corridor LOS rows for source-driven tables (Gate & Corridor template; Hamburg corridor pattern).
  app.get('/api/v1/dashboards/sources/corridor-los', { preHandler: requirePermission(ctx, 'dashboards.read') }, async () => {
    const losLetter = (n: number): string => 'ABCDEF'[Math.max(1, Math.min(6, Math.round(n))) - 1];
    const rows = [];
    for (let i = 1; i <= 12; i++) {
      const segId = `twn-corridor-s${String(i).padStart(2, '0')}`;
      const speed = ctx.telemetry.latest(segId, 'avg_speed');
      const los = ctx.telemetry.latest(segId, 'los_class');
      const flow = ctx.telemetry.latest(segId, 'flow');
      rows.push({
        segment: segId,
        name: stores.entities.get(segId)?.display_name ?? segId,
        avg_speed: typeof speed?.value === 'number' ? speed.value : null,
        los_class: typeof los?.value === 'number' ? losLetter(los.value) : null,
        flow: typeof flow?.value === 'number' ? flow.value : null,
        data_mode: (speed?.data_mode ?? 'SIMULATED') as DataMode,
      });
    }
    return {
      total: rows.length,
      items: rows,
      data_mode: 'SIMULATED' as DataMode,
      source_id: 'sim://corridor-detectors',
      ingested_at: new Date().toISOString(),
    };
  });

  // Broker topic stats (Platform Health template table).
  app.get('/api/v1/dashboards/sources/broker-topics', { preHandler: requirePermission(ctx, 'dashboards.read') }, async () => ({
    total: ctx.bus.topics().length,
    items: ctx.bus.topics(),
    data_mode: 'LIVE' as DataMode,
    source_id: 'bus://in-process',
    ingested_at: new Date().toISOString(),
  }));

  // ---------- CRUD ----------

  app.get('/api/v1/dashboards', { preHandler: requirePermission(ctx, 'dashboards.read') }, async () => {
    const items = [...stores.dashboards.values()].map((d) => ({
      dashboard_id: d.dashboard_id,
      name: d.name,
      description: d.description,
      template: d.template,
      widget_count: d.widgets.length,
      updated_at: d.updated_at,
      updated_by: d.updated_by,
    }));
    items.sort((a, b) => Number(b.template) - Number(a.template) || a.name.localeCompare(b.name));
    return { total: items.length, items };
  });

  app.get<{ Params: { id: string } }>('/api/v1/dashboards/:id', { preHandler: requirePermission(ctx, 'dashboards.read') }, async (req, reply) => {
    const d = stores.dashboards.get(req.params.id);
    if (!d) return notFound(reply, req.params.id);
    return d;
  });

  app.post<{ Body: { name?: string; description?: string; from_template?: string } }>(
    '/api/v1/dashboards',
    { preHandler: requirePermission(ctx, 'dashboards.write') },
    async (req, reply) => {
      const actor = actorOf(req, ctx);
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
      if (!name) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'name is required' });
      let widgets: DashboardWidget[] = [];
      let description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 400) : '';
      if (req.body?.from_template) {
        const tpl = stores.dashboards.get(req.body.from_template);
        if (!tpl) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `template ${req.body.from_template} not found` });
        widgets = tpl.widgets.map((w) => ({ ...w, grid: { ...w.grid }, binding: w.binding ? { ...w.binding } : undefined, options: w.options ? { ...w.options } : undefined }));
        if (!description) description = `Copied from template "${tpl.name}".`;
      }
      const id = `dash-${ulid().toLowerCase()}`;
      const dash: DashboardDef = {
        dashboard_id: id,
        tenant_id: ctx.world.tenant_id,
        workspace_id: ctx.world.workspace_id,
        name,
        description,
        template: false,
        widgets,
        updated_at: new Date().toISOString(),
        updated_by: actor.user,
      };
      stores.dashboards.set(id, dash);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dashboard.create', object_type: 'dashboard', object_id: id, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'dashboard.created', { dashboard_id: id, from_template: req.body?.from_template ?? null });
      return reply.code(201).send(dash);
    },
  );

  app.patch<{ Params: { id: string }; Body: { name?: string; description?: string; widgets?: Partial<DashboardWidget>[] } }>(
    '/api/v1/dashboards/:id',
    { preHandler: requirePermission(ctx, 'dashboards.write') },
    async (req, reply) => {
      const d = stores.dashboards.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      const actor = actorOf(req, ctx);
      // DTO whitelist: name / description / widgets only (widgets replace wholesale).
      if (typeof req.body?.name === 'string' && req.body.name.trim()) d.name = req.body.name.trim().slice(0, 120);
      if (typeof req.body?.description === 'string') d.description = req.body.description.trim().slice(0, 400);
      if (Array.isArray(req.body?.widgets)) {
        if (req.body.widgets.length > 40) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'a dashboard holds at most 40 widgets' });
        const clean = req.body.widgets.map((w, i) => sanitizeWidget(w, i));
        if (clean.some((w) => w === null)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `widget kind must be one of: ${WIDGET_KINDS.join(', ')}` });
        d.widgets = clean as DashboardWidget[];
      }
      d.updated_at = new Date().toISOString();
      d.updated_by = actor.user;
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dashboard.update', object_type: 'dashboard', object_id: d.dashboard_id, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'dashboard.updated', { dashboard_id: d.dashboard_id, widgets: d.widgets.length });
      return d;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/v1/dashboards/:id', { preHandler: requirePermission(ctx, 'dashboards.write') }, async (req, reply) => {
    const d = stores.dashboards.get(req.params.id);
    if (!d) return notFound(reply, req.params.id);
    if (d.template) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'template dashboards ship with the Port Pack and cannot be deleted — copy them instead' });
    const actor = actorOf(req, ctx);
    stores.dashboards.delete(d.dashboard_id);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dashboard.delete', object_type: 'dashboard', object_id: d.dashboard_id, ip: actor.ip });
    ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'dashboard.deleted', { dashboard_id: d.dashboard_id });
    return reply.code(204).send();
  });
}
