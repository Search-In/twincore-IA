/**
 * admin-svc — Tenancy, white-label theming, entitlements, standards matrix,
 * SBOM/credits, export center, and TwinCore Ops (health/DC-DR/backup/storage/bench).
 * D1-4, D1-5 — FR-LIC-001..005 (§16), FR-INT-001 + §15.1 matrix, §17 admin console,
 * FR-OPS-001..004 (§14), §19 bench story.
 * Slice implementation follows the registry-svc exemplar pattern.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import {
  IA_TWINCORE_THEME, NEUTRAL_CLIENT_THEME, channelsFor,
  type DataMode, type Entity, type ThemeTokens, type Workspace,
} from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';
import { verifyChain } from '@twincore/audit-svc';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '../../..');
// Serverless hosts (read-only bundle FS) point this at their writable tmp dir.
const BACKUP_DIR = process.env.TWINCORE_BACKUP_DIR ?? join(REPO_ROOT, 'data/backups');

// ---------------------------------------------------------------- SBOM (FR-LIC-004)
// Honest static component list; versions resolved from the actual package.json
// files at boot (fs read is server-side only). Licenses verified per package.

interface SbomComponent {
  name: string;
  version: string;
  license: string;
  purpose: string;
  scope: 'runtime' | 'dev' | 'python-sim';
}

function readPkg(rel: string): Record<string, string> {
  try {
    const p = JSON.parse(readFileSync(join(REPO_ROOT, rel), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return { ...(p.dependencies ?? {}), ...(p.devDependencies ?? {}) };
  } catch {
    return {};
  }
}

function buildSbom(): SbomComponent[] {
  const versions = {
    ...readPkg('package.json'),
    ...readPkg('apps/viz-web/package.json'),
    ...readPkg('services/demo-host/package.json'),
  };
  const v = (name: string, fallback = 'unresolved'): string => (versions[name] ?? fallback).replace(/^[\^~]/, '');
  const rows: [string, string, string, string, SbomComponent['scope']][] = [
    ['react', v('react'), 'MIT', 'UI framework (viz-web console)', 'runtime'],
    ['react-dom', v('react-dom'), 'MIT', 'React DOM renderer', 'runtime'],
    ['@cloudscape-design/components', v('@cloudscape-design/components'), 'Apache-2.0', 'Design system — every console surface', 'runtime'],
    ['@cloudscape-design/board-components', v('@cloudscape-design/board-components'), 'Apache-2.0', 'Dashboard board layout', 'runtime'],
    ['@cloudscape-design/collection-hooks', v('@cloudscape-design/collection-hooks'), 'Apache-2.0', 'Table filtering/sorting hooks', 'runtime'],
    ['@cloudscape-design/design-tokens', v('@cloudscape-design/design-tokens'), 'Apache-2.0', 'Theme tokens', 'runtime'],
    ['@cloudscape-design/global-styles', v('@cloudscape-design/global-styles'), 'Apache-2.0', 'Dark/light mode styles', 'runtime'],
    ['three', v('three'), 'MIT', '3D scene rendering (TwinCore Viz)', 'runtime'],
    ['uplot', v('uplot'), 'MIT', 'High-density time-series charts', 'runtime'],
    ['zustand', v('zustand'), 'MIT', 'UI state management', 'runtime'],
    ['react-router-dom', v('react-router-dom'), 'MIT', 'Console routing', 'runtime'],
    ['fastify', v('fastify'), 'MIT', 'Service HTTP framework (all TwinCore services)', 'runtime'],
    ['@fastify/cors', v('@fastify/cors'), 'MIT', 'CORS plugin', 'runtime'],
    ['@fastify/static', v('@fastify/static'), 'MIT', 'Static file serving (console build)', 'runtime'],
    ['@fastify/websocket', v('@fastify/websocket'), 'MIT', 'Live WS channels to the console', 'runtime'],
    ['ulid', v('ulid'), 'MIT', 'Sortable unique identifiers', 'runtime'],
    ['tsx', v('tsx'), 'MIT', 'TypeScript runtime (demo profile)', 'dev'],
    ['vite', v('vite'), 'MIT', 'Console bundler/dev server', 'dev'],
    ['typescript', v('typescript'), 'Apache-2.0', 'Type system', 'dev'],
    ['fastapi', '0.115', 'MIT', 'Python simulation service framework (sim profile)', 'python-sim'],
    ['uvicorn', '0.34', 'BSD-3-Clause', 'ASGI server for the sim service', 'python-sim'],
    ['simpy', '4.1', 'MIT', 'Discrete-event simulation engine (scenario runs)', 'python-sim'],
  ];
  return rows.map(([name, version, license, purpose, scope]) => ({ name, version, license, purpose, scope }));
}

const HONESTY_STATEMENT =
  'IA TwinCore uses and adapts open-source components (listed here and exported as a CycloneDX SBOM). ' +
  'We never claim from-scratch invention of components we did not write. The value claim is: integration, ' +
  'port domain packs, workflow design, security hardening, and delivery capability (§0.2.2).';

// ---------------------------------------------------------------- standards (§15.1)

interface StandardRow {
  standard: string;
  support: 'In' | 'Partial' | 'ROADMAP';
  where: string;
  evidence_route: string;
}

const STANDARDS: StandardRow[] = [
  { standard: 'MQTT 3.1.1 / 5', support: 'In', where: 'Mosquitto edge + MQTT connector (hydro-meteo fleet)', evidence_route: '/connectors' },
  { standard: 'OPC UA (client, subscriptions)', support: 'In', where: 'Ingest connector — quay crane PLC tags', evidence_route: '/connectors' },
  { standard: 'Kafka protocol / CloudEvents 1.0', support: 'In', where: 'Platform bus envelope + broker console', evidence_route: '/brokers' },
  { standard: 'OGC GeoJSON / GeoPackage / Shapefile / KML', support: 'In', where: 'Layer import pipeline (TwinCore Fuse)', evidence_route: '/fuse/layers' },
  { standard: 'OGC API-Features (serve internal layers)', support: 'In', where: 'registry-svc read endpoint — GET /api/v1/ogc/collections', evidence_route: '/fuse/layers' },
  { standard: 'Esri Feature Service / I3S (consume)', support: 'Partial', where: 'ArcGIS SDK in deployment profile (mandated GIS OEM); demo-lite ships the offline cached basemap', evidence_route: '/fuse/layers' },
  { standard: 'OGC 3D Tiles (consume)', support: 'Partial', where: 'Scene layers consume pre-tiled samples in demo profile; streaming consume in deployment profile', evidence_route: '/scenes' },
  { standard: 'IFC 2x3 / 4 (import; subset export)', support: 'In', where: 'fuse-svc model pipeline + Export Center IFC-subset', evidence_route: '/fuse/models' },
  { standard: 'glTF 2.0 (import / export)', support: 'In', where: 'Asset pipeline + scene structure export', evidence_route: '/scenes' },
  { standard: 'LAS / LAZ', support: 'Partial', where: 'Reality data pre-tiled in Phase A; native tiler is Phase B', evidence_route: '/fuse/layers' },
  { standard: 'UCUM units', support: 'In', where: 'Ingest normalization; every telemetry channel declares a UCUM unit on its twin type', evidence_route: '/registry/types' },
  { standard: 'NGSI-LD-style context API (documented subset)', support: 'In', where: 'registry-svc compat endpoint — GET /ngsi-ld/v1/entities?options=keyValues', evidence_route: '/registry/entities' },
  { standard: 'DTDL v3 export / TwinMaker component export', support: 'In', where: 'Twin type converter — GET /api/v1/types/:id/export?format=dtdl|twinmaker', evidence_route: '/registry/types' },
  { standard: 'AIS ITU-R M.1371 (AIVDM decode)', support: 'In', where: 'AIS connector (AIVDM replay in demo profile)', evidence_route: '/connectors' },
  { standard: 'RFC5424 syslog / JSON-Lines audit', support: 'In', where: 'audit-svc SIEM ship (hash-chained ledger export)', evidence_route: '/shield/siem' },
  { standard: 'OpenAPI 3.1', support: 'In', where: 'API portal — generated spec + try-it console', evidence_route: '/portal' },
  { standard: 'SFTP / CSV / Parquet batch', support: 'In', where: 'File-drop connector (container-moves backfill)', evidence_route: '/connectors' },
];

// ---------------------------------------------------------------- helpers

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'workspace';
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

interface Provenance {
  exported_at: string;
  workspace: string;
  sources: string[];
  data_mode_mix: Partial<Record<DataMode, number>>;
  assumption_ids: string[];
  generator: 'IA TwinCore Export Center';
}

function exportEnvelope(
  ctx: PlatformContext,
  filename: string,
  mediaType: string,
  content: string,
  sources: string[],
  modeMix: Partial<Record<DataMode, number>>,
  assumptionIds: string[] = [],
): { provenance: Provenance; filename: string; media_type: string; content: string } {
  return {
    provenance: {
      exported_at: new Date().toISOString(),
      workspace: ctx.world.workspace_id,
      sources,
      data_mode_mix: modeMix,
      assumption_ids: assumptionIds,
      generator: 'IA TwinCore Export Center',
    },
    filename,
    media_type: mediaType,
    content,
  };
}

// ---------------------------------------------------------------- plugin

export async function registerAdmin(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const SBOM = buildSbom();
  const THEMES: ThemeTokens[] = [IA_TWINCORE_THEME, NEUTRAL_CLIENT_THEME];

  app.get('/api/v1/admin/status', async () => ({ service: 'admin-svc', status: 'ok', booted_at: ctx.bootedAt }));

  // ================================================================ Tenancy (FR-LIC-001)

  app.get('/api/v1/tenants', async () => ({
    total: stores.tenants.size,
    items: [...stores.tenants.values()],
  }));

  app.get('/api/v1/workspaces', async () => ({
    total: stores.workspaces.size,
    items: [...stores.workspaces.values()],
    note: 'Demo-lite serves live data from the single seeded workspace; additional workspaces are real tenancy records awaiting their own connectors.',
  }));

  // FR-LIC-005 — instantiation (the 15-minute-test backend).
  app.post<{
    Body: {
      display_name?: string;
      template?: string;
      theme_id?: string;
      crs?: string;
      timezone?: string;
      aoi?: { type: 'Polygon'; coordinates: [number, number][][] };
      ontology_packs?: string[];
      sample_data?: boolean;
    };
  }>('/api/v1/workspaces', { preHandler: requirePermission(ctx, 'workspace.write') }, async (req, reply) => {
    const b = req.body ?? {};
    const actor = actorOf(req, ctx);
    if (!b.display_name || !b.display_name.trim()) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'display_name is required' });
    }
    if (b.template !== 'blank' && b.template !== 'port') {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: "template must be 'blank' or 'port' (Airport/Rail/Campus are ROADMAP)" });
    }
    if (b.theme_id && !THEMES.some((t) => t.theme_id === b.theme_id)) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown theme_id '${b.theme_id}'` });
    }
    if (b.aoi && (b.aoi.type !== 'Polygon' || !Array.isArray(b.aoi.coordinates) || !b.aoi.coordinates[0]?.length)) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'aoi must be a GeoJSON Polygon' });
    }
    let workspaceId = slugify(b.display_name);
    for (let i = 2; stores.workspaces.has(workspaceId); i++) workspaceId = `${slugify(b.display_name)}-${i}`;

    // DTO whitelist — never spread req.body into stores (OWASP API-3).
    const ws: Workspace & { theme_id?: string; note?: string } = {
      tenant_id: ctx.world.tenant_id,
      workspace_id: workspaceId,
      display_name: b.display_name.trim(),
      template: b.template,
      crs: b.crs ?? 'EPSG:32643',
      timezone: b.timezone ?? 'Asia/Kolkata',
      aoi: b.aoi,
      ontology_packs: (b.ontology_packs ?? ['core@1.0.0']).filter((p) => typeof p === 'string').slice(0, 8),
      sample_data: b.sample_data === true, // OFF by default — client workspaces start clean
      created_at: new Date().toISOString(),
      status: 'provisioning',
      theme_id: b.theme_id ?? IA_TWINCORE_THEME.theme_id,
      note: 'Demo-lite: this workspace is a real tenancy record; live data continues to stream in the seeded workspace until its first connector is wired.',
    };
    stores.workspaces.set(workspaceId, ws);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'workspace.create', object_type: 'workspace', object_id: workspaceId, after_ref: b.template, ip: actor.ip });
    ctx.bus.publish(`tw.${ctx.world.tenant_id}.${workspaceId}.lifecycle`, 'workspace.created', { workspace_id: workspaceId, template: b.template });

    setTimeout(() => {
      const w = stores.workspaces.get(workspaceId);
      if (w && w.status === 'provisioning') {
        w.status = 'ready';
        ctx.push('workspace-ready', { workspace_id: workspaceId });
        ctx.bus.publish(`tw.${ctx.world.tenant_id}.${workspaceId}.lifecycle`, 'workspace.ready', { workspace_id: workspaceId });
      }
    }, 2500);

    return reply.code(201).send(ws);
  });

  // ================================================================ Theming (FR-LIC-002)

  app.get('/api/v1/themes', async () => ({ total: THEMES.length, items: THEMES }));

  app.put<{ Params: { id: string }; Body: { theme_id?: string } & Partial<ThemeTokens> }>(
    '/api/v1/tenants/:id/theme',
    { preHandler: requirePermission(ctx, 'theme.write') },
    async (req, reply) => {
      const tenant = stores.tenants.get(req.params.id);
      if (!tenant) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `tenant ${req.params.id} not found` });
      const b = req.body ?? {};
      const actor = actorOf(req, ctx);
      let next: ThemeTokens;
      if (b.theme_id && !b.product_name) {
        const preset = THEMES.find((t) => t.theme_id === b.theme_id);
        if (!preset) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown theme_id '${b.theme_id}' (ia-twincore | neutral-client)` });
        next = { ...preset };
      } else if (b.product_name) {
        // DTO whitelist of theme token fields.
        next = {
          theme_id: b.theme_id ?? `custom-${Date.now()}`,
          product_name: String(b.product_name).slice(0, 60),
          product_suffix: String(b.product_suffix ?? tenant.theme.product_suffix).slice(0, 80),
          vendor_name: String(b.vendor_name ?? tenant.theme.vendor_name).slice(0, 80),
          logo_text: String(b.logo_text ?? b.product_name).slice(0, 40),
          color_accent: /^#[0-9a-fA-F]{6}$/.test(String(b.color_accent)) ? String(b.color_accent) : tenant.theme.color_accent,
          color_accent_dark: /^#[0-9a-fA-F]{6}$/.test(String(b.color_accent_dark)) ? String(b.color_accent_dark) : tenant.theme.color_accent_dark,
          footer_legal: String(b.footer_legal ?? tenant.theme.footer_legal).slice(0, 400),
          portal_domain: String(b.portal_domain ?? tenant.theme.portal_domain).slice(0, 120),
        };
      } else {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'provide theme_id (preset) or full theme tokens with product_name' });
      }
      tenant.theme = next;
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'tenant.theme_update', object_type: 'tenant', object_id: tenant.tenant_id, after_ref: next.theme_id, ip: actor.ip });
      ctx.push('theme-update', next);
      return { tenant_id: tenant.tenant_id, theme: next, note: 'White-label flip is configuration, not code (FR-LIC-002).' };
    },
  );

  // ================================================================ Entitlements (FR-LIC-003)

  app.get('/api/v1/entitlements', async () => ({
    total: stores.entitlements.size,
    items: [...stores.entitlements.values()],
    verification: {
      algorithm: 'Ed25519',
      status: 'demo-profile informative signature — license files are signed and verified offline in the deployment profile',
      offline_operation: 'Grace-period + telemetry-free offline verification (Gov-friendly): no phone-home required.',
    },
  }));

  const ALL_MODULES: { key: string; label: string }[] = [
    { key: 'registry', label: 'TwinCore Registry' },
    { key: 'ingest', label: 'TwinCore Ingest' },
    { key: 'store', label: 'TwinCore Store' },
    { key: 'fuse', label: 'TwinCore Fuse' },
    { key: 'viz', label: 'TwinCore Viz' },
    { key: 'simulate', label: 'TwinCore Simulate' },
    { key: 'rules', label: 'TwinCore Rules' },
    { key: 'api', label: 'TwinCore API' },
    { key: 'shield', label: 'TwinCore Shield' },
    { key: 'ops', label: 'TwinCore Ops' },
    { key: 'admin', label: 'Admin Console' },
    { key: 'pack-port', label: 'Port Accelerator Pack' },
  ];

  app.get<{ Querystring: { tenant?: string } }>('/api/v1/entitlements/modules', async (req) => {
    const tenantId = req.query.tenant ?? ctx.world.tenant_id;
    const ent = stores.entitlements.get(tenantId);
    return {
      tenant_id: tenantId,
      edition: ent?.edition ?? 'unlicensed',
      modules: ALL_MODULES.map((m) => ({ ...m, enabled: ent?.modules.includes(m.key) ?? false })),
      note: 'Feature-gate source of truth: disabled modules render locked cards with upgrade hints, never broken screens.',
    };
  });

  // ================================================================ Standards (§15.1)

  app.get('/api/v1/standards', async () => ({
    total: STANDARDS.length,
    items: STANDARDS,
    rule: 'Every row is TRUE in software or explicitly Partial/ROADMAP — no gray claims (§15.1).',
  }));

  // ================================================================ SBOM & credits (FR-LIC-004)

  app.get('/api/v1/sbom', async () => ({
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      component: { type: 'application', name: 'ia-twincore', version: '1.0.0', description: 'IA TwinCore — digital twin platform (Template Edition + Port Accelerator Pack)' },
      manufacture: { name: 'Intelligent Assist' },
    },
    components: SBOM.map((c) => ({
      type: 'library',
      name: c.name,
      version: c.version,
      licenses: [{ license: { id: c.license } }],
      description: c.purpose,
      scope: c.scope === 'runtime' ? 'required' : 'optional',
    })),
  }));

  app.get('/api/v1/credits', async () => ({
    honesty_statement: HONESTY_STATEMENT,
    items: SBOM,
    acknowledgements: [
      'Cloudscape Design System (Apache-2.0) — the console design language.',
      'three.js (MIT) — 3D twin scenes.',
      'uPlot (MIT) — telemetry charts.',
      'Powered by Grafana in the compose profile for platform observability dashboards.',
    ],
  }));

  // ================================================================ Export center (FR-INT-001)

  app.get<{ Querystring: { format?: string } }>(
    '/api/v1/export/entities',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const format = req.query.format ?? 'json';
      const entities = [...stores.entities.values()];
      const actor = actorOf(req, ctx);
      const mix = { SIMULATED: entities.length };
      let out;
      if (format === 'csv') {
        const header = 'entity_id,display_name,types,tags,lifecycle,lon,lat,created_at';
        const rows = entities.map((e) => {
          const c = e.geometry?.kind === 'point' ? e.geometry.coordinates : ['', ''];
          return [e.entity_id, e.display_name, e.types.join('|'), e.tags.join('|'), e.lifecycle, c[0], c[1], e.created_at].map(csvEscape).join(',');
        });
        out = exportEnvelope(ctx, 'twincore-entities.csv', 'text/csv', [header, ...rows].join('\n'), ['registry-svc entities store'], mix);
      } else if (format === 'geojson') {
        const toGeom = (g: NonNullable<Entity['geometry']>): Record<string, unknown> => {
          if (g.kind === 'point') return { type: 'Point', coordinates: g.coordinates };
          if (g.kind === 'line') return { type: 'LineString', coordinates: g.coordinates };
          if (g.kind === 'polygon') return { type: 'Polygon', coordinates: g.coordinates };
          return { type: 'Point', coordinates: [g.origin[0], g.origin[1]] };
        };
        const features = entities
          .filter((e) => e.geometry)
          .map((e) => ({
            type: 'Feature' as const,
            id: e.entity_id,
            properties: { display_name: e.display_name, types: e.types, tags: e.tags, lifecycle: e.lifecycle },
            geometry: toGeom(e.geometry as NonNullable<Entity['geometry']>),
          }));
        out = exportEnvelope(ctx, 'twincore-entities.geojson', 'application/geo+json', JSON.stringify({ type: 'FeatureCollection', features }, null, 2), ['registry-svc entities store'], mix);
      } else if (format === 'json') {
        out = exportEnvelope(ctx, 'twincore-entities.json', 'application/json', JSON.stringify(entities, null, 2), ['registry-svc entities store'], mix);
      } else {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown format '${format}' (csv|geojson|json)` });
      }
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'export.entities', object_type: 'export', object_id: format, ip: actor.ip });
      return out;
    },
  );

  app.get<{ Querystring: { format?: string } }>(
    '/api/v1/export/graph',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      if ((req.query.format ?? 'json') !== 'json') {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: "graph export supports format 'json'" });
      }
      const actor = actorOf(req, ctx);
      const nodes = [...stores.entities.values()].map((e) => ({ entity_id: e.entity_id, display_name: e.display_name, types: e.types }));
      const edges = [...stores.relationships.values()];
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'export.graph', object_type: 'export', object_id: 'graph-json', ip: actor.ip });
      return exportEnvelope(ctx, 'twincore-graph.json', 'application/json', JSON.stringify({ nodes, edges }, null, 2), ['registry-svc knowledge graph'], { SIMULATED: nodes.length });
    },
  );

  app.get<{ Querystring: { entity?: string; channel?: string; from?: string; to?: string; format?: string } }>(
    '/api/v1/export/telemetry',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const { entity, channel } = req.query;
      if (!entity || !channel) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'entity and channel query parameters are required' });
      const e = stores.entities.get(entity);
      if (!e) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `entity ${entity} not found` });
      if (!channelsFor(entity).includes(channel)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `entity ${entity} does not emit channel '${channel}' (${channelsFor(entity).join(', ') || 'none'})` });
      }
      const to = req.query.to ? Date.parse(req.query.to) : ctx.clock.nowMs();
      const from = req.query.from ? Date.parse(req.query.from) : to - 24 * 3600_000;
      if (Number.isNaN(from) || Number.isNaN(to) || !(from < to)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'from must be a valid ISO time preceding to' });
      }
      const stepS = Math.max(30, Math.round((to - from) / 1000 / 2000));
      const rows = ctx.telemetry.history(entity, channel, from, to, stepS * 1000);
      const actor = actorOf(req, ctx);
      const header = 'ts,entity_id,channel,value,data_mode';
      const csv = [header, ...rows.map((r) => `${r.ts},${entity},${channel},${r.value},SIMULATED`)].join('\n');
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'export.telemetry', object_type: 'export', object_id: `${entity}/${channel}`, ip: actor.ip });
      return exportEnvelope(
        ctx,
        `twincore-telemetry-${entity}-${channel}.csv`,
        'text/csv',
        csv,
        [`sim://signals/${entity}/${channel}`],
        { SIMULATED: rows.length },
        ['A-006'],
      );
    },
  );

  // glTF 2.0 structure export — asset header + node transforms; no meshes (honest subset).
  app.get<{ Params: { id: string }; Querystring: { format?: string } }>(
    '/api/v1/export/scene/:id',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      if ((req.query.format ?? 'gltf') !== 'gltf') {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: "scene export supports format 'gltf'" });
      }
      const scene = stores.scenes.get(req.params.id);
      if (!scene) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `scene ${req.params.id} not found` });
      const actor = actorOf(req, ctx);
      const flat: { name: string; translation: number[]; scale: number[]; extras: Record<string, unknown> }[] = [];
      const walk = (nodes: typeof scene.nodes): void => {
        for (const n of nodes) {
          flat.push({
            name: n.name,
            translation: n.transform.position,
            scale: n.transform.scale,
            extras: { kind: n.kind, asset_ref: n.asset_ref, rotation_deg: n.transform.rotation_deg, geo_anchor: n.geo_anchor, tag: n.tag },
          });
          if (n.children?.length) walk(n.children);
        }
      };
      walk(scene.nodes);
      const gltf = {
        asset: {
          version: '2.0',
          generator: 'IA TwinCore Export Center',
          extras: { note: 'Structure export: node graph and transforms only; mesh geometry travels in the full asset pipeline (§15.3).' },
        },
        scene: 0,
        scenes: [{ name: scene.name, nodes: flat.map((_, i) => i) }],
        nodes: flat,
      };
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'export.scene_gltf', object_type: 'export', object_id: scene.scene_id, ip: actor.ip });
      return exportEnvelope(ctx, `${scene.scene_id}.gltf`, 'model/gltf+json', JSON.stringify(gltf, null, 2), [`scene store ${scene.scene_id} v${scene.version}`], { SIMULATED: flat.length });
    },
  );

  // IFC-subset SPF export (§15.3 'IFC-subset') — bound elements of an engineering model.
  app.get<{ Params: { modelId: string } }>(
    '/api/v1/export/ifc-subset/:modelId',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      // API-first internally too: fetch the model through the fuse-svc surface.
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/fuse/models/${req.params.modelId}`,
        headers: { 'x-demo-role': String(req.headers['x-demo-role'] ?? 'operator'), 'x-demo-user': String(req.headers['x-demo-user'] ?? '') },
      });
      if (res.statusCode === 404) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `engineering model ${req.params.modelId} not found` });
      if (res.statusCode !== 200) return reply.code(res.statusCode).send(res.json());
      const m = res.json() as {
        model_id: string; name: string; source_file: string; schema: string;
        elements: { guid: string; ifc_class: string; name: string; storey: string; system: string }[];
        bindings: { rule: string; bound: { guid: string; entity_id: string }[] }[];
      };
      const bound = new Map<string, string>();
      for (const b of m.bindings) for (const el of b.bound) bound.set(el.guid, el.entity_id);
      const ts = new Date().toISOString();
      const lines: string[] = [
        'ISO-10303-21;',
        'HEADER;',
        "FILE_DESCRIPTION(('IA TwinCore IFC-subset structure export — bound elements only; full-fidelity IFC travels through the fuse pipeline (§15.3)'),'2;1');",
        `FILE_NAME('${m.model_id}-subset.ifc','${ts}',('IA TwinCore Export Center'),('Intelligent Assist'),'twincore-export','','');`,
        `FILE_SCHEMA(('${m.schema}'));`,
        'ENDSEC;',
        'DATA;',
        `#1=IFCPROJECT('${sha256(m.model_id).slice(0, 22)}',$,'${m.name.replace(/'/g, '')}','IFC-subset export',$,$,$,$,$);`,
      ];
      let n = 2;
      for (const el of m.elements) {
        const entityRef = bound.get(el.guid);
        lines.push(`#${n}=IFCBUILDINGELEMENTPROXY('${el.guid}',$,'${el.name.replace(/'/g, '')}','${el.ifc_class} | storey=${el.storey} | system=${el.system}${entityRef ? ` | twin=${entityRef}` : ''}',$,$,$,$,$);`);
        n++;
      }
      lines.push('ENDSEC;', 'END-ISO-10303-21;');
      const actor = actorOf(req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'export.ifc_subset', object_type: 'export', object_id: m.model_id, ip: actor.ip });
      return exportEnvelope(ctx, `${m.model_id}-subset.ifc`, 'application/x-step', lines.join('\n'), [`fuse-svc ${m.model_id} (${m.source_file})`], { CACHED: m.elements.length });
    },
  );

  // ================================================================ Ops (FR-OPS-001..004)

  async function metricsSnapshot(): Promise<Record<string, number>> {
    const res = await app.inject({ method: 'GET', url: '/metrics' });
    const out: Record<string, number> = {};
    for (const line of res.body.split('\n')) {
      const m = line.match(/^(twincore_\w+) ([\d.]+)$/);
      if (m) out[m[1]] = parseFloat(m[2]);
    }
    return out;
  }

  app.get('/api/v1/ops/health', async () => {
    const metrics = await metricsSnapshot();
    const ready = (await app.inject({ method: 'GET', url: '/readyz' })).json() as { services: { name: string; ok: boolean }[] };
    return {
      services: ready.services,
      metrics: {
        api_p95_ms: metrics.twincore_api_p95_ms ?? 0,
        api_p95_target_ms: 300,
        requests_total: metrics.twincore_requests_total ?? 0,
        ws_clients: metrics.twincore_ws_clients ?? 0,
        bus_topics: ctx.bus.topics().length,
        entities: stores.entities.size,
        audit_len: stores.auditLedger.length,
        uptime_s: Math.round((Date.now() - Date.parse(ctx.bootedAt)) / 1000),
      },
      clock: ctx.clock.state(),
      data_mode: 'LIVE' as DataMode,
      source_id: 'ops://self-metrics',
      ingested_at: new Date().toISOString(),
    };
  });

  // FR-STO-002 — storage tiers panel (labelled estimates, demo profile).
  app.get('/api/v1/ops/storage', async () => {
    const channels = [...stores.entities.keys()].reduce((s, id) => s + channelsFor(id).length, 0);
    const samplesPerDayPerChannel = 2880; // 30 s cadence equivalent
    const bytesPerRow = 64; // uncompressed hypertable row incl. indexes (estimate)
    const hotDays = 7;
    const warmDays = 83;
    const hotMb = (channels * samplesPerDayPerChannel * hotDays * bytesPerRow) / 1e6;
    const warmMb = (channels * samplesPerDayPerChannel * warmDays * bytesPerRow) / 1e6 / 8;
    let coldMb = 0;
    if (existsSync(BACKUP_DIR)) {
      for (const f of readdirSync(BACKUP_DIR)) coldMb += statSync(join(BACKUP_DIR, f)).size / 1e6;
    }
    return {
      tiers: {
        hot: { desc: 'Uncompressed hypertables — last 7 days, sub-second query', est_mb: Math.round(hotMb), tech: 'TimescaleDB hypertables, 1-day chunks', policy: 'compress after 7 days' },
        warm: { desc: 'Columnar-compressed chunks — days 8–90', est_mb: Math.round(warmMb), tech: 'Timescale native compression', ratio: '≈8:1 (Timescale typical — labelled estimate)', policy: 'tier to object storage after 90 days' },
        cold: { desc: 'Parquet exports + snapshots in MinIO (demo-lite: data/backups on disk)', est_mb: Math.round(coldMb * 10) / 10, tech: 'Parquet on S3-compatible object store', policy: 'retain 7 years per record class; lifecycle rules per bucket' },
      },
      lifecycle: 'ingest → hot hypertable (7 d) → compressed warm chunks (90 d) → Parquet cold tier (object store) → retention purge with certificate',
      channels_tracked: channels,
      data_mode: 'SIMULATED' as DataMode,
      source_id: 'ops://storage-estimator',
      ingested_at: new Date().toISOString(),
      note: 'Demo profile estimates derived from live store sizes and seeded cadences; compose profile reads real hypertable/chunk stats.',
    };
  });

  // FR-OPS-002 — backup + restore drill (BCP as a live demo).
  app.post('/api/v1/ops/backup', { preHandler: requirePermission(ctx, 'ops.write') }, async (req, reply) => {
    const actor = actorOf(req, ctx);
    mkdirSync(BACKUP_DIR, { recursive: true });
    const iso = new Date().toISOString().replace(/[:.]/g, '-');
    const file = `backup-${iso}.json`;
    const snapshot = {
      created_at: new Date().toISOString(),
      tenant_id: ctx.world.tenant_id,
      workspace_id: ctx.world.workspace_id,
      seed: ctx.seed,
      counts: {
        entities: stores.entities.size,
        relationships: stores.relationships.size,
        vessel_calls: ctx.world.calls.length,
        layers: stores.layers.size,
        scenes: stores.scenes.size,
        dashboards: stores.dashboards.size,
        rules: stores.rules.size,
        assumptions: stores.assumptions.size,
        audit_records: stores.auditLedger.length,
      },
      entities: [...stores.entities.values()],
      relationships: [...stores.relationships.values()],
      vessel_calls: ctx.world.calls,
      layers: [...stores.layers.values()],
      layer_payloads: Object.fromEntries(stores.layerPayloads),
      scenes: [...stores.scenes.values()],
      dashboards: [...stores.dashboards.values()],
      rules: [...stores.rules.values()],
      assumptions: [...stores.assumptions.values()],
      audit_head: stores.auditLedger.length ? { seq: stores.auditLedger[stores.auditLedger.length - 1].seq, hash: stores.auditLedger[stores.auditLedger.length - 1].hash } : null,
    };
    const body = JSON.stringify(snapshot);
    writeFileSync(join(BACKUP_DIR, file), body);
    const manifest = {
      file,
      created_at: snapshot.created_at,
      sha256: sha256(body),
      size_bytes: Buffer.byteLength(body),
      counts: snapshot.counts,
      target: 'MinIO bucket twincore-backups in compose profile; data/backups on disk in demo-lite',
    };
    writeFileSync(join(BACKUP_DIR, `${file}.manifest.json`), JSON.stringify(manifest, null, 2));
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'ops.backup', object_type: 'backup', object_id: file, after_ref: manifest.sha256.slice(0, 16), ip: actor.ip });
    return reply.code(201).send(manifest);
  });

  app.get('/api/v1/ops/backups', async () => {
    if (!existsSync(BACKUP_DIR)) return { total: 0, items: [] };
    const items = readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.manifest.json'))
      .map((f) => JSON.parse(readFileSync(join(BACKUP_DIR, f), 'utf8')))
      .sort((a: { created_at: string }, b: { created_at: string }) => (a.created_at < b.created_at ? 1 : -1));
    return { total: items.length, items };
  });

  app.post('/api/v1/ops/restore-drill', { preHandler: requirePermission(ctx, 'ops.write') }, async (req, reply) => {
    const actor = actorOf(req, ctx);
    if (!existsSync(BACKUP_DIR)) {
      return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'no backups yet — run POST /api/v1/ops/backup first' });
    }
    const backups = readdirSync(BACKUP_DIR).filter((f) => f.startsWith('backup-') && f.endsWith('.json') && !f.endsWith('.manifest.json')).sort();
    if (!backups.length) {
      return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'no backups yet — run POST /api/v1/ops/backup first' });
    }
    const latest = backups[backups.length - 1];
    const drillId = `drill-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const started = new Date().toISOString();
    const steps: { name: string; ok: boolean; detail: string }[] = [];
    const total = 5;
    const report = (i: number, name: string, ok: boolean, detail: string): void => {
      steps.push({ name, ok, detail });
      ctx.push('drill-progress', { drill_id: drillId, step: i, total, name, ok, detail });
    };

    // Restore into a parallel in-memory set (never mutates live stores) and smoke-test it.
    let snap: {
      counts: Record<string, number>;
      entities: Entity[];
      relationships: { relationship_id: string; from_entity: string; to_entity: string }[];
      vessel_calls?: { call_id: string }[];
      layer_payloads: Record<string, { type?: string; features?: unknown[] }>;
      scenes: { scene_id: string; nodes: unknown[]; camera_home?: unknown }[];
    };
    try {
      snap = JSON.parse(readFileSync(join(BACKUP_DIR, latest), 'utf8'));
    } catch {
      return reply.code(500).send({ statusCode: 500, error: 'Internal Server Error', message: `backup ${latest} is not parseable JSON` });
    }
    const restored = new Map(snap.entities.map((e) => [e.entity_id, e]));
    // Graph endpoints resolve against restored entities OR the vessel-call schedule
    // (allocatedTo edges legitimately target call-XXXX records).
    const callIds = new Set((snap.vessel_calls ?? []).map((c) => c.call_id));
    const resolvable = (id: string): boolean => restored.has(id) || callIds.has(id);

    report(1, 'Snapshot parses & counts match manifest', snap.entities.length === snap.counts.entities && snap.relationships.length === snap.counts.relationships, `entities ${snap.entities.length}/${snap.counts.entities}, relationships ${snap.relationships.length}/${snap.counts.relationships} (${latest})`);
    await sleep(400);

    const probe = snap.entities[Math.floor(snap.entities.length / 2)];
    const live = stores.entities.get(probe.entity_id);
    report(2, 'Entity spot-check against live registry', !!live && live.display_name === probe.display_name, `${probe.entity_id} → '${probe.display_name}' present in restored set and live registry`);
    await sleep(400);

    const sampleRels = snap.relationships.filter((_, i) => i % Math.max(1, Math.floor(snap.relationships.length / 25)) === 0);
    const brokenRel = sampleRels.find((r) => !resolvable(r.from_entity) || !resolvable(r.to_entity));
    report(3, 'Relationship referential integrity (sample)', !brokenRel, brokenRel ? `broken: ${brokenRel.relationship_id}` : `${sampleRels.length} sampled edges resolve both endpoints (entities + vessel calls)`);
    await sleep(400);

    const payloads = Object.entries(snap.layer_payloads ?? {});
    const badLayer = payloads.find(([, p]) => !p || p.type !== 'FeatureCollection' || !Array.isArray(p.features));
    report(4, 'Layer payloads parse as GeoJSON FeatureCollections', !badLayer, badLayer ? `invalid payload: ${badLayer[0]}` : `${payloads.length} layer payloads valid`);
    await sleep(400);

    const badScene = (snap.scenes ?? []).find((s) => !Array.isArray(s.nodes) || !s.nodes.length || !s.camera_home);
    const chain = verifyChain(stores.auditLedger);
    report(5, 'Scenes valid & audit chain verifies', !badScene && chain.ok, `${(snap.scenes ?? []).length} scenes structurally valid; audit chain ok=${chain.ok} over ${chain.checked} records`);
    await sleep(200);

    const finished = new Date().toISOString();
    const result = steps.every((s) => s.ok) ? 'PASS' : 'FAIL';
    const unsigned = { drill_id: drillId, backup_file: latest, started, finished, steps, result };
    const drillReport = { ...unsigned, signed: `sha256:${sha256(JSON.stringify(unsigned))}` };
    mkdirSync(BACKUP_DIR, { recursive: true });
    writeFileSync(join(BACKUP_DIR, `${drillId}.json`), JSON.stringify(drillReport, null, 2));
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'ops.restore_drill', object_type: 'drill', object_id: drillId, outcome: result === 'PASS' ? 'success' : 'error', after_ref: drillReport.signed.slice(0, 23), ip: actor.ip });
    ctx.push('drill-progress', { drill_id: drillId, step: total, total, name: 'Drill complete', ok: result === 'PASS', detail: `signed ${drillReport.signed.slice(0, 23)}…` });
    return reply.code(201).send(drillReport);
  });

  app.get('/api/v1/ops/drills', async () => {
    if (!existsSync(BACKUP_DIR)) return { total: 0, items: [] };
    const items = readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('drill-') && f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(BACKUP_DIR, f), 'utf8')))
      .sort((a: { started: string }, b: { started: string }) => (a.started < b.started ? 1 : -1));
    return { total: items.length, items };
  });

  // §19 — the multi-terabyte story: method + measured results, never claims.
  app.get('/api/v1/ops/bench', async () => {
    let results: unknown = null;
    const resultsPath = join(REPO_ROOT, 'bench/RESULTS.json');
    if (existsSync(resultsPath)) {
      try {
        results = JSON.parse(readFileSync(resultsPath, 'utf8'));
      } catch {
        results = null;
      }
    }
    return {
      method: [
        { run: 'a', name: 'Sustained ingest', target: '≥ 25,000 msg/s for 10 min on demo hardware, with consumer-lag chart', harness: 'bench/ingest-bench.ts', status: results ? 'see results' : 'not yet executed — runs before evaluation day' },
        { run: 'b', name: '100 GB batch backfill', target: 'Container-moves CSV/Parquet backfill with throughput curve', harness: 'bench/ (backfill profile)', status: results ? 'see results' : 'not yet executed — runs before evaluation day' },
        { run: 'c', name: '1 TB query p95', target: 'Query p95 on a 1 TB compressed synthetic dataset, executed once on rented hardware; produces docs/BENCHMARK_REPORT.md', harness: 'bench/ (rented-hardware profile)', status: results ? 'see results' : 'not yet executed — runs before evaluation day' },
      ],
      results,
      honest_note:
        'The demo rig is laptop-scale; the architecture and measured benchmarks are how we get to multi-TB — here is the method and the numbers. We never claim to run multi-TB inside this demo.',
    };
  });
}
