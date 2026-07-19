/**
 * rules-svc — Rules, alerts, issues (§11 FR-RUL-001..004; D1-2 workflow, D1-4 audit feed).
 *
 * - FR-RUL-001: in-module evaluation engine, 5 s cadence on the platform clock —
 *   threshold rules with hysteresis, spatial AIS pair-proximity for vessels transiting
 *   the approach channel, temporal stale-data watchdog (notes the DATA_MODE flip to
 *   CACHED). Composite/rate-of-change are stored in the data model; the visual editor
 *   and evaluators are ROADMAP (labelled in the UI).
 * - FR-RUL-002: alert lifecycle raised→acked→assigned→resolved with notes; fan-out =
 *   in-app WS channel 'alerts' + bus topic tw.<t>.<w>.alerts (webhook fan-out via
 *   portal subscriptions; email is a stub in the demo profile).
 * - FR-RUL-003: issues & observations CRUD pinned to entities + map locations.
 * - FR-RUL-004: every rule/alert/issue mutation emits an audit event.
 */

import type { FastifyInstance } from 'fastify';
import {
  distanceM, unitFor, vesselStateAt,
  type Alert, type AlertSeverity, type AlertState, type Entity, type Issue, type RuleDef, type RuleKind,
} from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

const KINDS: RuleKind[] = ['threshold', 'rate_of_change', 'spatial', 'temporal', 'composite'];
const SEVERITIES: AlertSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];
const OPEN_STATES: AlertState[] = ['raised', 'acked', 'assigned'];
const OPEN_ALERT_CAP = 200;
const EVAL_INTERVAL_MS = 5000;

let idSeq = 0;
const nextId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}${(idSeq++).toString(36).padStart(3, '0')}`;

interface EngineState {
  /** condition key (`rule:entity` or `rule:a|b`) → alert_id raised for it (dedupe + auto-resolve). */
  active: Map<string, string>;
  lastRunAt: string | null;
  runs: number;
  started: boolean;
}

const engine: EngineState = { active: new Map(), lastRunAt: null, runs: 0, started: false };

export async function registerRules(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const topic = `tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.alerts`;
  const scope = { tenant_id: ctx.world.tenant_id, workspace_id: ctx.world.workspace_id };
  const platformNowIso = (): string => new Date(ctx.clock.nowMs()).toISOString();

  seedDemoIssues(ctx);

  // ---------------- Rules (FR-RUL-001) ----------------

  app.get('/api/v1/rules', { preHandler: requirePermission(ctx, 'alerts.read') }, async () => ({
    total: stores.rules.size,
    items: [...stores.rules.values()].sort((a, b) => a.rule_id.localeCompare(b.rule_id)),
    engine: {
      evaluation_interval_s: EVAL_INTERVAL_MS / 1000,
      last_run_at: engine.lastRunAt,
      evaluations: engine.runs,
      active_conditions: engine.active.size,
    },
  }));

  app.post<{ Body: Partial<RuleDef> }>('/api/v1/rules', { preHandler: requirePermission(ctx, 'rules.write') }, async (req, reply) => {
    const b = req.body ?? {};
    const err = validateRuleInput(b, false);
    if (err) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: err });
    const actor = actorOf(req, ctx);
    // DTO whitelist (OWASP API-3): only these fields are accepted.
    const rule: RuleDef = {
      rule_id: nextId('rule-usr'),
      name: String(b.name).trim(),
      kind: b.kind as RuleKind,
      enabled: b.enabled !== false,
      severity: b.severity as AlertSeverity,
      target: sanitizeTarget(b.target),
      config: sanitizeConfig(b.kind as RuleKind, b.config ?? {}),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...scope,
    };
    stores.rules.set(rule.rule_id, rule);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'rule.create', object_type: 'rule', object_id: rule.rule_id, ip: actor.ip });
    ctx.bus.publish(topic, 'rule.created', { rule_id: rule.rule_id, kind: rule.kind });
    return reply.code(201).send(rule);
  });

  app.patch<{ Params: { id: string }; Body: Partial<RuleDef> }>('/api/v1/rules/:id', { preHandler: requirePermission(ctx, 'rules.write') }, async (req, reply) => {
    const rule = stores.rules.get(req.params.id);
    if (!rule) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `rule ${req.params.id} not found` });
    const b = req.body ?? {};
    const merged = { ...rule, ...pickRuleFields(b), kind: rule.kind }; // kind is immutable
    const err = validateRuleInput(merged, true);
    if (err) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: err });
    const actor = actorOf(req, ctx);
    if (b.name !== undefined) rule.name = String(b.name).trim();
    if (b.enabled !== undefined) rule.enabled = Boolean(b.enabled);
    if (b.severity !== undefined) rule.severity = b.severity as AlertSeverity;
    if (b.target !== undefined) rule.target = sanitizeTarget(b.target);
    if (b.config !== undefined) rule.config = sanitizeConfig(rule.kind, b.config);
    rule.updated_at = new Date().toISOString();
    // Active-condition keys are kept intentionally: the next tick re-evaluates them
    // under the new config and auto-resolves alerts whose condition no longer holds.
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'rule.update', object_type: 'rule', object_id: rule.rule_id, ip: actor.ip });
    ctx.bus.publish(topic, 'rule.updated', { rule_id: rule.rule_id, enabled: rule.enabled });
    return rule;
  });

  app.delete<{ Params: { id: string } }>('/api/v1/rules/:id', { preHandler: requirePermission(ctx, 'rules.write') }, async (req, reply) => {
    const rule = stores.rules.get(req.params.id);
    if (!rule) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `rule ${req.params.id} not found` });
    const actor = actorOf(req, ctx);
    stores.rules.delete(rule.rule_id);
    for (const key of [...engine.active.keys()]) if (key.startsWith(`${rule.rule_id}:`)) engine.active.delete(key);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'rule.delete', object_type: 'rule', object_id: rule.rule_id, ip: actor.ip });
    ctx.bus.publish(topic, 'rule.deleted', { rule_id: rule.rule_id });
    return reply.code(204).send();
  });

  // ---------------- Alerts (FR-RUL-002) ----------------

  app.get<{ Querystring: { state?: string; severity?: string; entity?: string; rule?: string; limit?: string } }>(
    '/api/v1/alerts',
    { preHandler: requirePermission(ctx, 'alerts.read') },
    async (req) => {
      let list = [...stores.alerts.values()];
      const { state, severity, entity, rule } = req.query;
      if (state === 'open') list = list.filter((a) => OPEN_STATES.includes(a.state));
      else if (state) list = list.filter((a) => a.state === state);
      if (severity) list = list.filter((a) => a.severity === severity);
      if (entity) list = list.filter((a) => a.entity_id === entity);
      if (rule) list = list.filter((a) => a.rule_id === rule);
      list.sort((a, b) => (a.raised_at < b.raised_at ? 1 : -1)); // newest first
      const limit = Math.min(parseInt(req.query.limit ?? '200', 10) || 200, 500);
      return {
        total: list.length,
        items: list.slice(0, limit),
        data_mode: 'SIMULATED',
        source_id: 'svc://rules-engine',
        ingested_at: new Date().toISOString(),
      };
    },
  );

  app.get('/api/v1/alerts/summary', { preHandler: requirePermission(ctx, 'alerts.read') }, async () => {
    const by_severity: Record<AlertSeverity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    const by_state: Record<AlertState, number> = { raised: 0, acked: 0, assigned: 0, resolved: 0 };
    for (const a of stores.alerts.values()) {
      by_state[a.state]++;
      if (a.state !== 'resolved') by_severity[a.severity]++;
    }
    return {
      open_total: by_state.raised + by_state.acked + by_state.assigned,
      by_severity,
      by_state,
      data_mode: 'SIMULATED',
      source_id: 'svc://rules-engine',
      ingested_at: new Date().toISOString(),
    };
  });

  app.post<{ Params: { id: string }; Body: { note?: string } }>('/api/v1/alerts/:id/ack', { preHandler: requirePermission(ctx, 'alerts.write') }, async (req, reply) => {
    const a = stores.alerts.get(req.params.id);
    if (!a) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `alert ${req.params.id} not found` });
    if (a.state === 'resolved') return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: 'alert is already resolved' });
    if (a.state !== 'raised') return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: `cannot ack from state '${a.state}'` });
    const actor = actorOf(req, ctx);
    a.state = 'acked';
    a.acked_at = platformNowIso();
    if (req.body?.note?.trim()) a.notes.push({ ts: platformNowIso(), author: actor.user, text: req.body.note.trim() });
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'alert.ack', object_type: 'alert', object_id: a.alert_id, ip: actor.ip });
    ctx.bus.publish(topic, 'alert.acked', { alert_id: a.alert_id, by: actor.user });
    ctx.push('alerts', { kind: 'updated', alert: a });
    return a;
  });

  app.post<{ Params: { id: string }; Body: { assignee?: string; note?: string } }>('/api/v1/alerts/:id/assign', { preHandler: requirePermission(ctx, 'alerts.write') }, async (req, reply) => {
    const a = stores.alerts.get(req.params.id);
    if (!a) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `alert ${req.params.id} not found` });
    if (a.state === 'resolved') return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: 'alert is already resolved' });
    const assignee = req.body?.assignee?.trim();
    if (!assignee) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'assignee is required' });
    const actor = actorOf(req, ctx);
    a.state = 'assigned';
    a.assigned_to = assignee;
    if (!a.acked_at) a.acked_at = platformNowIso();
    a.notes.push({ ts: platformNowIso(), author: actor.user, text: req.body?.note?.trim() || `Assigned to ${assignee}` });
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'alert.assign', object_type: 'alert', object_id: a.alert_id, ip: actor.ip });
    ctx.bus.publish(topic, 'alert.assigned', { alert_id: a.alert_id, assignee });
    ctx.push('alerts', { kind: 'updated', alert: a });
    return a;
  });

  app.post<{ Params: { id: string }; Body: { note?: string } }>('/api/v1/alerts/:id/resolve', { preHandler: requirePermission(ctx, 'alerts.write') }, async (req, reply) => {
    const a = stores.alerts.get(req.params.id);
    if (!a) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `alert ${req.params.id} not found` });
    if (a.state === 'resolved') return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: 'alert is already resolved (cannot resolve twice)' });
    const note = req.body?.note?.trim();
    if (!note) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'a resolution note is required' });
    const actor = actorOf(req, ctx);
    a.state = 'resolved';
    a.resolved_at = platformNowIso();
    a.notes.push({ ts: platformNowIso(), author: actor.user, text: note });
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'alert.resolve', object_type: 'alert', object_id: a.alert_id, ip: actor.ip });
    ctx.bus.publish(topic, 'alert.resolved', { alert_id: a.alert_id, by: actor.user });
    ctx.push('alerts', { kind: 'updated', alert: a });
    return a;
  });

  // ---------------- Issues & observations (FR-RUL-003) ----------------

  app.get<{ Querystring: { status?: string; entity?: string } }>('/api/v1/issues', { preHandler: requirePermission(ctx, 'issues.read') }, async (req) => {
    let list = [...stores.issues.values()];
    if (req.query.status) list = list.filter((i) => i.status === req.query.status);
    if (req.query.entity) list = list.filter((i) => i.entity_id === req.query.entity);
    list.sort((a, b) => (a.raised_at < b.raised_at ? 1 : -1));
    return { total: list.length, items: list };
  });

  app.get<{ Params: { id: string } }>('/api/v1/issues/:id', { preHandler: requirePermission(ctx, 'issues.read') }, async (req, reply) => {
    const i = stores.issues.get(req.params.id);
    if (!i) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `issue ${req.params.id} not found` });
    return i;
  });

  app.post<{ Body: { title?: string; detail?: string; entity_id?: string; location?: { lon?: number; lat?: number }; photos?: string[] } }>(
    '/api/v1/issues',
    { preHandler: requirePermission(ctx, 'issues.write') },
    async (req, reply) => {
      const b = req.body ?? {};
      const title = b.title?.trim();
      const detail = b.detail?.trim();
      if (!title) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'title is required' });
      if (!detail) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'detail is required' });
      if (b.entity_id && !stores.entities.has(b.entity_id)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `entity ${b.entity_id} not found — pin issues to registered twin entities` });
      }
      let location: Issue['location'];
      if (b.location) {
        const { lon, lat } = b.location;
        if (typeof lon !== 'number' || typeof lat !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'location must be { lon, lat } in EPSG:4326' });
        }
        location = { kind: 'point', coordinates: [lon, lat], crs: 'EPSG:4326' };
      }
      const actor = actorOf(req, ctx);
      // DTO whitelist; photo attachments are metadata-only in the demo profile (MinIO in compose).
      const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 10).map((p) => String(p).split('/').pop()!.slice(0, 120)).filter(Boolean);
      const issue: Issue = {
        issue_id: nextId('iss'),
        title, detail,
        entity_id: b.entity_id || undefined,
        location,
        status: 'open',
        raised_by: actor.user,
        raised_at: platformNowIso(),
        photos,
        ...scope,
      };
      stores.issues.set(issue.issue_id, issue);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'issue.create', object_type: 'issue', object_id: issue.issue_id, ip: actor.ip });
      ctx.bus.publish(topic, 'issue.created', { issue_id: issue.issue_id, entity_id: issue.entity_id ?? null });
      return reply.code(201).send(issue);
    },
  );

  const NEXT_STATUS: Record<Issue['status'], Issue['status'] | undefined> = { open: 'in_review', in_review: 'resolved', resolved: 'closed', closed: undefined };

  app.patch<{ Params: { id: string }; Body: { title?: string; detail?: string; status?: Issue['status']; photos?: string[] } }>(
    '/api/v1/issues/:id',
    { preHandler: requirePermission(ctx, 'issues.write') },
    async (req, reply) => {
      const issue = stores.issues.get(req.params.id);
      if (!issue) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `issue ${req.params.id} not found` });
      const b = req.body ?? {};
      if (b.status !== undefined && b.status !== issue.status) {
        if (NEXT_STATUS[issue.status] !== b.status) {
          return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: `invalid transition ${issue.status} → ${b.status} (workflow: open → in_review → resolved → closed)` });
        }
        issue.status = b.status;
      }
      if (b.title?.trim()) issue.title = b.title.trim();
      if (b.detail?.trim()) issue.detail = b.detail.trim();
      if (Array.isArray(b.photos)) issue.photos = b.photos.slice(0, 10).map((p) => String(p).split('/').pop()!.slice(0, 120)).filter(Boolean);
      const actor = actorOf(req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'issue.update', object_type: 'issue', object_id: issue.issue_id, ip: actor.ip });
      ctx.bus.publish(topic, 'issue.updated', { issue_id: issue.issue_id, status: issue.status });
      return issue;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/v1/issues/:id', { preHandler: requirePermission(ctx, 'issues.write') }, async (req, reply) => {
    const issue = stores.issues.get(req.params.id);
    if (!issue) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `issue ${req.params.id} not found` });
    const actor = actorOf(req, ctx);
    stores.issues.delete(issue.issue_id);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'issue.delete', object_type: 'issue', object_id: issue.issue_id, ip: actor.ip });
    ctx.bus.publish(topic, 'issue.deleted', { issue_id: issue.issue_id });
    return reply.code(204).send();
  });

  // ---------------- Evaluation engine (FR-RUL-001, FR-RUL-004) ----------------
  if (!engine.started) {
    engine.started = true;
    setTimeout(() => evaluate(ctx, topic), 1500); // first pass shortly after boot
    setInterval(() => evaluate(ctx, topic), EVAL_INTERVAL_MS);
  }
}

// ==================== engine internals ====================

function evaluate(ctx: PlatformContext, topic: string): void {
  const t = ctx.clock.nowMs();
  engine.lastRunAt = new Date(t).toISOString();
  engine.runs++;
  const openCount = [...ctx.stores.alerts.values()].filter((a) => a.state !== 'resolved').length;
  const canRaise = openCount < OPEN_ALERT_CAP; // sanity cap

  for (const rule of ctx.stores.rules.values()) {
    if (!rule.enabled) continue;
    try {
      if (rule.kind === 'threshold') evalThreshold(ctx, topic, rule, t, canRaise);
      else if (rule.kind === 'spatial') evalSpatial(ctx, topic, rule, t, canRaise);
      else if (rule.kind === 'temporal') evalTemporal(ctx, topic, rule, t, canRaise);
      // composite / rate_of_change: stored in the data model; evaluators are ROADMAP.
    } catch {
      /* one rule failing must not break the tick */
    }
  }
}

function resolveTargets(ctx: PlatformContext, rule: RuleDef): Entity[] {
  const ids = rule.target.entity_ids;
  if (ids?.length) return ids.map((id) => ctx.stores.entities.get(id)).filter((e): e is Entity => !!e);
  const typeIds = rule.target.type_ids ?? [];
  if (!typeIds.length) return [];
  const out: Entity[] = [];
  for (const e of ctx.stores.entities.values()) {
    if (e.types.some((type) => typeIds.includes(type))) out.push(e);
  }
  return out;
}

/** Short station/asset code from a display name, e.g. 'Met Station M1 (Harbour)' → 'M1'. */
function shortName(e: Entity): string {
  const m = e.display_name.match(/\b([A-Z]{1,3}-?\d{1,3})\b/);
  return m ? m[1] : e.display_name;
}

const fmt = (v: number): string => v.toLocaleString('en-IN', { maximumFractionDigits: 1 });

function evalThreshold(ctx: PlatformContext, topic: string, rule: RuleDef, t: number, canRaise: boolean): void {
  const channel = rule.target.channel;
  if (!channel) return;
  const cfg = rule.config as { gte?: number; lte?: number; hysteresis?: number };
  const hys = typeof cfg.hysteresis === 'number' ? Math.max(cfg.hysteresis, 0) : 0;
  for (const e of resolveTargets(ctx, rule)) {
    const p = ctx.telemetry.latest(e.entity_id, channel);
    if (!p || typeof p.value !== 'number') continue;
    const v = p.value;
    const key = `${rule.rule_id}:${e.entity_id}`;
    const breach = (typeof cfg.gte === 'number' && v >= cfg.gte) || (typeof cfg.lte === 'number' && v <= cfg.lte);
    const cleared =
      (typeof cfg.gte !== 'number' || v < cfg.gte - hys) &&
      (typeof cfg.lte !== 'number' || v > cfg.lte + hys);
    const unit = p.unit && p.unit !== '1' ? ` ${p.unit}` : '';
    if (!engine.active.has(key) && breach && canRaise) {
      const limit = typeof cfg.gte === 'number' ? `≥ ${fmt(cfg.gte)}${unit}` : `≤ ${fmt(cfg.lte!)}${unit}`;
      raiseAlert(ctx, topic, rule, key, e.entity_id,
        `${rule.name}: ${shortName(e)} ${fmt(v)}${unit}`,
        `${channel} = ${fmt(v)}${unit} on ${e.display_name} — limit ${limit}, hysteresis ${fmt(hys)}${unit}. ` +
        `Evaluated at platform time ${new Date(t).toISOString()}. Trigger telemetry: ${p.data_mode} (${p.source_id}).`);
    } else if (engine.active.has(key) && cleared) {
      autoResolve(ctx, topic, key, `Condition cleared — ${channel} = ${fmt(v)}${unit} at ${new Date(t).toISOString()}.`);
    }
  }
}

function evalSpatial(ctx: PlatformContext, topic: string, rule: RuleDef, t: number, canRaise: boolean): void {
  const cfg = rule.config as { pair_distance_m?: number };
  const pd = typeof cfg.pair_distance_m === 'number' ? cfg.pair_distance_m : 250;
  const holdM = pd + 100; // clear hysteresis band
  const vessels = resolveTargets(ctx, rule).filter((e) => e.entity_id.startsWith('twn-vsl-'));
  const transit = vessels
    .map((e) => ({ e, st: vesselStateAt(ctx.world, e.entity_id, t) }))
    .filter(({ st }) => st.phase === 'inbound' || st.phase === 'departing'); // channel transit only
  const hold = new Set<string>();
  for (let i = 0; i < transit.length; i++) {
    for (let j = i + 1; j < transit.length; j++) {
      const [a, b] = [transit[i], transit[j]].sort((x, y) => x.e.entity_id.localeCompare(y.e.entity_id));
      const d = distanceM(a.st.pos, b.st.pos);
      const key = `${rule.rule_id}:${a.e.entity_id}|${b.e.entity_id}`;
      if (d < holdM) hold.add(key);
      if (d < pd && !engine.active.has(key) && canRaise) {
        raiseAlert(ctx, topic, rule, key, a.e.entity_id,
          `${rule.name}: ${a.e.display_name} & ${b.e.display_name} ${fmt(d)} m`,
          `Pair distance ${fmt(d)} m < limit ${fmt(pd)} m in the Main Approach Channel ` +
          `(${a.e.display_name} ${a.st.phase}, ${b.e.display_name} ${b.st.phase}). ` +
          `Evaluated at platform time ${new Date(t).toISOString()}. AIS positions: SIMULATED (sim://ais-replay).`);
      }
    }
  }
  for (const key of [...engine.active.keys()]) {
    if (key.startsWith(`${rule.rule_id}:`) && !hold.has(key)) {
      autoResolve(ctx, topic, key, `Condition cleared — vessels separated beyond ${fmt(holdM)} m or left the channel at ${new Date(t).toISOString()}.`);
    }
  }
}

function evalTemporal(ctx: PlatformContext, topic: string, rule: RuleDef, t: number, canRaise: boolean): void {
  const channel = rule.target.channel;
  if (!channel) return;
  const cfg = rule.config as { no_data_min?: number; flip_data_mode?: string };
  const staleMs = (typeof cfg.no_data_min === 'number' ? cfg.no_data_min : 5) * 60_000;
  for (const e of resolveTargets(ctx, rule)) {
    const rec = ctx.telemetry.recorded(e.entity_id, channel);
    const key = `${rule.rule_id}:${e.entity_id}`;
    if (!rec.length) {
      // No LIVE-wired points for this stream: the deterministic simulator is always fresh,
      // so the watchdog only arms once a connector has recorded real ingests.
      if (engine.active.has(key)) autoResolve(ctx, topic, key, 'Recorded stream removed — watchdog disarmed.');
      continue;
    }
    const newest = Date.parse(rec[rec.length - 1].ts);
    const ageMin = (t - newest) / 60_000;
    if (!engine.active.has(key) && t - newest > staleMs && canRaise) {
      raiseAlert(ctx, topic, rule, key, e.entity_id,
        `${rule.name}: ${shortName(e)} silent ${fmt(ageMin)} min`,
        `Newest recorded ${channel} point (${rec[rec.length - 1].ts}) is older than ${cfg.no_data_min ?? 5} min. ` +
        `Stream DATA_MODE flips to ${cfg.flip_data_mode ?? 'CACHED'} until fresh data arrives (informational). ` +
        `Evaluated at platform time ${new Date(t).toISOString()}.`);
    } else if (engine.active.has(key) && t - newest <= staleMs) {
      autoResolve(ctx, topic, key, `Fresh data received at ${rec[rec.length - 1].ts} — stream is LIVE again.`);
    }
  }
}

function raiseAlert(ctx: PlatformContext, topic: string, rule: RuleDef, condKey: string, entityId: string, title: string, detail: string): void {
  // Dedupe: one open alert per rule+entity (re-attach to it if the operator hasn't resolved it).
  for (const a of ctx.stores.alerts.values()) {
    if (a.rule_id === rule.rule_id && a.entity_id === entityId && a.state !== 'resolved') {
      engine.active.set(condKey, a.alert_id);
      return;
    }
  }
  const now = new Date(ctx.clock.nowMs()).toISOString();
  const alert: Alert = {
    alert_id: nextId('alr'),
    rule_id: rule.rule_id,
    entity_id: entityId,
    severity: rule.severity,
    state: 'raised',
    title,
    detail,
    raised_at: now,
    notes: [],
    data_mode: 'SIMULATED',
    tenant_id: ctx.world.tenant_id,
    workspace_id: ctx.world.workspace_id,
  };
  ctx.stores.alerts.set(alert.alert_id, alert);
  engine.active.set(condKey, alert.alert_id);
  ctx.audit({ actor: 'rules-engine', actor_role: 'system', action: 'alert.raise', object_type: 'alert', object_id: alert.alert_id });
  ctx.bus.publish(topic, 'alert.raised', { alert_id: alert.alert_id, rule_id: rule.rule_id, entity_id: entityId, severity: alert.severity });
  ctx.push('alerts', { kind: 'raised', alert });
}

function autoResolve(ctx: PlatformContext, topic: string, condKey: string, noteText: string): void {
  const alertId = engine.active.get(condKey);
  engine.active.delete(condKey);
  if (!alertId) return;
  const a = ctx.stores.alerts.get(alertId);
  if (!a || a.state === 'resolved') return;
  const now = new Date(ctx.clock.nowMs()).toISOString();
  a.state = 'resolved';
  a.resolved_at = now;
  a.notes.push({ ts: now, author: 'rules-engine', text: `Auto-resolved. ${noteText}` });
  ctx.audit({ actor: 'rules-engine', actor_role: 'system', action: 'alert.auto_resolve', object_type: 'alert', object_id: a.alert_id });
  ctx.bus.publish(topic, 'alert.resolved', { alert_id: a.alert_id, auto: true });
  ctx.push('alerts', { kind: 'resolved', alert: a });
}

// ==================== validation helpers ====================

function pickRuleFields(b: Partial<RuleDef>): Partial<RuleDef> {
  const out: Partial<RuleDef> = {};
  if (b.name !== undefined) out.name = b.name;
  if (b.enabled !== undefined) out.enabled = b.enabled;
  if (b.severity !== undefined) out.severity = b.severity;
  if (b.target !== undefined) out.target = b.target;
  if (b.config !== undefined) out.config = b.config;
  return out;
}

function sanitizeTarget(t: RuleDef['target'] | undefined): RuleDef['target'] {
  if (!t) return {};
  return {
    entity_ids: Array.isArray(t.entity_ids) ? t.entity_ids.map(String).filter(Boolean).slice(0, 100) : undefined,
    type_ids: Array.isArray(t.type_ids) ? t.type_ids.map(String).filter(Boolean).slice(0, 20) : undefined,
    channel: t.channel ? String(t.channel) : undefined,
  };
}

function sanitizeConfig(kind: RuleKind, cfg: Record<string, unknown>): Record<string, unknown> {
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  if (kind === 'threshold') {
    return { gte: num(cfg.gte), lte: num(cfg.lte), hysteresis: num(cfg.hysteresis) ?? 0, note: cfg.note ? String(cfg.note).slice(0, 300) : undefined };
  }
  if (kind === 'spatial') return { pair_distance_m: num(cfg.pair_distance_m) ?? 250, within_layer: cfg.within_layer ? String(cfg.within_layer) : 'channel' };
  if (kind === 'temporal') return { no_data_min: num(cfg.no_data_min) ?? 5, flip_data_mode: 'CACHED' };
  if (kind === 'composite') return { op: cfg.op === 'any' ? 'any' : 'all', rules: Array.isArray(cfg.rules) ? cfg.rules.map(String).slice(0, 10) : [] };
  return { window_min: num(cfg.window_min) ?? 10, delta_gte: num(cfg.delta_gte) };
}

function validateRuleInput(b: Partial<RuleDef>, isPatch: boolean): string | null {
  if (!isPatch || b.name !== undefined) {
    if (!b.name || !String(b.name).trim()) return 'name is required';
  }
  if (!isPatch && !KINDS.includes(b.kind as RuleKind)) return `kind must be one of ${KINDS.join('|')}`;
  if (!isPatch || b.severity !== undefined) {
    if (!SEVERITIES.includes(b.severity as AlertSeverity)) return `severity must be one of ${SEVERITIES.join('|')}`;
  }
  const kind = b.kind as RuleKind;
  const cfg = (b.config ?? {}) as Record<string, unknown>;
  const target = b.target ?? {};
  if (kind === 'threshold') {
    if (!target.channel) return 'threshold rules require target.channel';
    if (!target.entity_ids?.length && !target.type_ids?.length) return 'threshold rules require target.entity_ids or target.type_ids';
    if (typeof cfg.gte !== 'number' && typeof cfg.lte !== 'number') return 'threshold rules require a numeric gte or lte bound';
    if (cfg.hysteresis !== undefined && (typeof cfg.hysteresis !== 'number' || cfg.hysteresis < 0)) return 'hysteresis must be a number ≥ 0';
  }
  if (kind === 'spatial') {
    if (typeof cfg.pair_distance_m !== 'number' || cfg.pair_distance_m <= 0) return 'spatial rules require pair_distance_m > 0';
  }
  if (kind === 'temporal') {
    if (typeof cfg.no_data_min !== 'number' || cfg.no_data_min < 1) return 'temporal rules require no_data_min ≥ 1';
    if (!target.channel) return 'temporal rules require target.channel';
  }
  return null;
}

// ==================== demo seed (extends the platform seed inside this slice only) ====================

function seedDemoIssues(ctx: PlatformContext): void {
  if (ctx.stores.issues.size > 0) return;
  const scope = { tenant_id: ctx.world.tenant_id, workspace_id: ctx.world.workspace_id };
  const t = ctx.clock.nowMs();
  const mk = (i: Omit<Issue, 'tenant_id' | 'workspace_id'>): void => {
    if (i.entity_id && !ctx.stores.entities.has(i.entity_id)) i.entity_id = undefined;
    ctx.stores.issues.set(i.issue_id, { ...i, ...scope });
  };
  mk({
    issue_id: 'iss-seed-001',
    title: 'Fender damage at Berth B2 — rubber unit cracked',
    detail: 'Visual inspection during morning rounds found a cracked fender rubber unit at the northern bollard pair. Berthing energy margin reduced; recommend survey before the next deep-draft call. (Fictional demo observation.)',
    entity_id: 'twn-berth-b2',
    status: 'open',
    raised_by: 'ravi.engineer',
    raised_at: new Date(t - 26 * 3600_000).toISOString(),
    photos: ['berth-b2-fender-north-041.jpg', 'berth-b2-fender-north-042.jpg'],
  });
  mk({
    issue_id: 'iss-seed-002',
    title: 'Pothole on Corridor Segment S02 slowing exit traffic',
    detail: 'Recurring pothole in the outer lane approximately 400 m past the gate complex. Trucks are merging into the inner lane, cutting corridor average speed during the evening peak. (Fictional demo observation.)',
    entity_id: 'twn-corridor-s02',
    status: 'in_review',
    raised_by: 'priya.operator',
    raised_at: new Date(t - 9 * 3600_000).toISOString(),
    photos: ['corridor-s02-pothole-118.jpg'],
  });
  mk({
    issue_id: 'iss-seed-003',
    title: 'Reefer plug row E — intermittent earth-fault trip',
    detail: 'Earth-fault breaker on yard block E1 reefer row tripped twice overnight; plugs 41–48 were re-fed from the spare feeder. Electrical team confirmed insulation test passed after re-termination. (Fictional demo observation.)',
    entity_id: 'twn-yard-e1',
    status: 'resolved',
    raised_by: 'meera.wsadmin',
    raised_at: new Date(t - 3 * 24 * 3600_000).toISOString(),
    photos: [],
  });
}
