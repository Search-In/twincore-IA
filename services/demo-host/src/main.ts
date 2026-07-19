/**
 * demo-host — single-process demo-profile runtime (ADR-0002).
 * Boots every TwinCore service plugin against one PlatformContext, serves the
 * viz-web build, runs the deterministic simulators on the platform clock, and
 * exposes /ws for live UI channels. Compose profile splits these same plugins
 * across containers behind Kong; the API surface is identical.
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildWorld, channelsFor, unitFor, vesselStateAt, callStatusAt, ROLES, maskPlate,
  type AuditRecord, type DataMode, type RoleId, type TelemetryPoint,
} from '@twincore/shared';
import {
  createBus, createClock, createTelemetry, resolveActor,
  type ClockMode, type PlatformContext, type Stores,
} from '@twincore/platform-core';
import { appendRecord, registerAudit } from '@twincore/audit-svc';
import { registerRegistry } from '@twincore/registry-svc';
import { registerIngest } from '@twincore/ingest-svc';
import { registerDms } from '@twincore/dms-svc';
import { registerRules } from '@twincore/rules-svc';
import { registerOrchestrator } from '@twincore/orchestrator-svc';
import { registerAdmin } from '@twincore/admin-svc';
import { seedPlatform } from './seed-platform.js';

const PORT = parseInt(process.env.TWINCORE_PORT ?? '4400', 10);
const SEED = process.env.TWINCORE_SEED ?? 'sagarpur-2026';

// ---------------- context ----------------
const world = buildWorld(SEED);
const clock = createClock();
const bus = createBus();
const telemetry = createTelemetry(world, () => clock.nowMs());

const stores: Stores = {
  entities: new Map(world.entities.map((e) => [e.entity_id, e])),
  relationships: new Map(world.relationships.map((r) => [r.relationship_id, r])),
  rules: new Map(), alerts: new Map(), issues: new Map(), documents: new Map(),
  scenarioTypes: new Map(), scenarios: new Map(), runs: new Map(), assumptions: new Map(),
  layers: new Map(), layerPayloads: new Map(), connectors: new Map(), schemas: new Map(), dlq: [],
  scenes: new Map(), dashboards: new Map(), apiKeys: new Map(), webhooks: new Map(),
  tenants: new Map(), workspaces: new Map(), entitlements: new Map(), auditLedger: [],
};

// WS hub
interface WsClient { socket: { send(data: string): void; readyState: number }; channels: Set<string> }
const wsClients = new Set<WsClient>();
function push(channel: string, payload: unknown): void {
  const msg = JSON.stringify({ channel, t_emit: Date.now(), payload });
  for (const c of wsClients) {
    if (c.socket.readyState === 1 && (c.channels.has(channel) || c.channels.has('*'))) c.socket.send(msg);
  }
}

const ctx: PlatformContext = {
  world, seed: SEED, bootedAt: new Date().toISOString(), clock, bus, stores, telemetry,
  audit(input) {
    const rec: AuditRecord = appendRecord(stores.auditLedger, {
      ts: new Date().toISOString(),
      tenant_id: world.tenant_id, workspace_id: world.workspace_id,
      actor: input.actor, actor_role: input.actor_role, action: input.action,
      object_type: input.object_type, object_id: input.object_id,
      before_ref: input.before_ref, after_ref: input.after_ref,
      ip: input.ip ?? '127.0.0.1', outcome: input.outcome ?? 'success',
    });
    bus.publish(`tw.${world.tenant_id}.${world.workspace_id}.audit`, 'audit.appended', { seq: rec.seq, action: rec.action });
    push('audit', rec);
    return rec;
  },
  push,
  dataModeFor(entityId) {
    // Recorded (connector-wired) points upgrade an entity family to LIVE.
    for (const ch of channelsFor(entityId)) {
      if (telemetry.recorded(entityId, ch).length) return 'LIVE';
    }
    return 'SIMULATED';
  },
};

seedPlatform(stores, world);

// ---------------- app ----------------
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' } });
await app.register(cors, { origin: true, allowedHeaders: ['content-type', 'x-demo-role', 'x-demo-user', 'x-api-key'] });
await app.register(websocket);

const __dirname = dirname(fileURLToPath(import.meta.url));
const webDist = join(__dirname, '../../../apps/viz-web/dist');
if (existsSync(webDist)) {
  await app.register(fastifyStatic, { root: webDist, wildcard: false });
  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/') || req.url.startsWith('/ngsi-ld/') || req.url.startsWith('/ws')) {
      return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `route ${req.url} not found` });
    }
    return reply.sendFile('index.html'); // SPA fallback
  });
}

// ---------------- platform endpoints ----------------
let requestCount = 0;
const latencies: number[] = [];
app.addHook('onRequest', async (req) => {
  (req as unknown as { t0: bigint }).t0 = process.hrtime.bigint();
  requestCount++;
});
app.addHook('onResponse', async (req) => {
  const t0 = (req as unknown as { t0?: bigint }).t0;
  if (t0) {
    latencies.push(Number(process.hrtime.bigint() - t0) / 1e6);
    if (latencies.length > 2000) latencies.splice(0, 1000);
  }
});

app.get('/healthz', async () => ({ status: 'ok' }));
app.get('/readyz', async () => ({ status: 'ready', services: ['registry', 'ingest', 'dms', 'rules', 'orchestrator', 'audit', 'admin'].map((s) => ({ name: `${s}-svc`, ok: true })) }));
app.get('/metrics', async (_req, reply) => {
  const sorted = [...latencies].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
  const lines = [
    '# HELP twincore_requests_total Total HTTP requests', '# TYPE twincore_requests_total counter',
    `twincore_requests_total ${requestCount}`,
    '# HELP twincore_api_p95_ms API p95 latency (ms)', '# TYPE twincore_api_p95_ms gauge',
    `twincore_api_p95_ms ${p95.toFixed(2)}`,
    '# HELP twincore_ws_clients Connected websocket clients', '# TYPE twincore_ws_clients gauge',
    `twincore_ws_clients ${wsClients.size}`,
    '# HELP twincore_entities Registered entities', '# TYPE twincore_entities gauge',
    `twincore_entities ${stores.entities.size}`,
    '# HELP twincore_audit_records Audit ledger length', '# TYPE twincore_audit_records counter',
    `twincore_audit_records ${stores.auditLedger.length}`,
  ];
  return reply.type('text/plain').send(lines.join('\n') + '\n');
});

app.get('/api/v1/platform/info', async () => ({
  product: stores.tenants.get(world.tenant_id)?.theme.product_name ?? 'IA TwinCore',
  profile: 'demo-lite',
  seed: SEED,
  booted_at: ctx.bootedAt,
  tenant: world.tenant_id,
  workspace: world.workspace_id,
  entities: stores.entities.size,
  relationships: stores.relationships.size,
  version: '1.0.0',
}));

// DATA_MODE banner source (INV-1, §0.2.5): most degraded mode + per-layer breakdown.
app.get('/api/v1/data-mode', async () => {
  const layers = [...stores.layers.values()].map((l) => ({ layer: l.name, layer_id: l.layer_id, data_mode: l.data_mode }));
  const streams: { layer: string; layer_id: string; data_mode: DataMode }[] = [
    { layer: 'AIS vessel positions', layer_id: 'stream-ais', data_mode: 'SIMULATED' },
    { layer: 'Hydro-meteo telemetry', layer_id: 'stream-hydromet', data_mode: 'SIMULATED' },
    { layer: 'Quay crane OPC-UA tags', layer_id: 'stream-opcua', data_mode: 'SIMULATED' },
    { layer: 'Gate events', layer_id: 'stream-gate', data_mode: 'SIMULATED' },
  ];
  // Live-wired connector points flip their stream to LIVE (the wizard demo moment).
  for (const [k] of stores.connectors) {
    const inst = stores.connectors.get(k)!;
    if (inst.status === 'active' && inst.instance_id.startsWith('conn-wizard-')) {
      streams.push({ layer: inst.name, layer_id: inst.instance_id, data_mode: 'LIVE' });
    }
  }
  const all = [...layers, ...streams];
  const order: DataMode[] = ['SIMULATED', 'CACHED', 'LIVE'];
  const worst = order.find((m) => all.some((x) => x.data_mode === m)) ?? 'LIVE';
  return { overall: worst, breakdown: all, clock: clock.state() };
});

// ---------------- auth (demo identity; Keycloak in compose profile) ----------------
app.get('/api/v1/auth/whoami', async (req) => {
  const a = resolveActor(req, ctx);
  return { user: a.user, role: a.role, via: a.via, role_info: ROLES.find((r) => r.role_id === a.role) };
});
app.get('/api/v1/auth/roles', async () => ROLES);
app.post<{ Body: { role: RoleId } }>('/api/v1/auth/role-switch', async (req, reply) => {
  const a = resolveActor(req, ctx);
  const target = ROLES.find((r) => r.role_id === req.body?.role);
  if (!target) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'unknown role' });
  ctx.audit({ actor: a.user, actor_role: a.role, action: `auth.role_switch:${target.role_id}`, object_type: 'session', object_id: a.user, ip: a.ip });
  return { ok: true, role: target.role_id, note: 'Demo identity: client stores the role and sends x-demo-role; Keycloak OIDC session in compose profile.' };
});

// ---------------- clock (§10.4) ----------------
app.get('/api/v1/clock', async () => ({ ...clockView() }));
app.put<{ Body: { mode: 'LIVE' | 'REPLAY'; from?: string; to?: string; speed?: number; paused?: boolean } }>('/api/v1/clock', async (req, reply) => {
  const b = req.body;
  const a = resolveActor(req, ctx);
  if (b.mode === 'LIVE') {
    clock.set({ mode: 'LIVE' });
  } else if (b.mode === 'REPLAY') {
    const from = b.from ? Date.parse(b.from) : Date.now() - 24 * 3600_000;
    const to = b.to ? Date.parse(b.to) : Date.now();
    if (!(from < to)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'from must precede to' });
    clock.set({ mode: 'REPLAY', from_ms: from, to_ms: to, speed: b.speed ?? 60, anchor_wall_ms: Date.now(), paused: b.paused ?? false, paused_at_ms: b.paused ? from : undefined });
  } else {
    return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'mode must be LIVE|REPLAY (SIM set by sim runs)' });
  }
  ctx.audit({ actor: a.user, actor_role: a.role, action: `clock.set:${b.mode}`, object_type: 'clock', object_id: 'platform', ip: a.ip });
  push('clock', clockView());
  return clockView();
});
function clockView() {
  return { ...clock.state(), platform_time: new Date(clock.nowMs()).toISOString() };
}

// ---------------- websocket ----------------
app.register(async (scoped) => {
  scoped.get('/ws', { websocket: true }, (conn) => {
    const client: WsClient = { socket: conn, channels: new Set(['clock']) };
    wsClients.add(client);
    conn.send(JSON.stringify({ channel: 'hello', t_emit: Date.now(), payload: { clock: clockView(), product: stores.tenants.get(world.tenant_id)?.theme.product_name } }));
    conn.on('message', (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (Array.isArray(msg.subscribe)) for (const ch of msg.subscribe) client.channels.add(String(ch));
        if (Array.isArray(msg.unsubscribe)) for (const ch of msg.unsubscribe) client.channels.delete(String(ch));
        if (msg.ping) conn.send(JSON.stringify({ channel: 'pong', t_emit: Date.now(), payload: { echo: msg.ping } }));
      } catch {
        /* ignore malformed frames */
      }
    });
    conn.on('close', () => wsClients.delete(client));
  });
});

// ---------------- service plugins ----------------
const { registerTelemetry } = await import('@twincore/ingest-svc/src/telemetry.js');
await registerTelemetry(app, ctx);
const { registerLayers } = await import('@twincore/registry-svc/src/layers.js');
await registerLayers(app, ctx);
const { registerScenes } = await import('@twincore/registry-svc/src/scenes.js');
await registerScenes(app, ctx);
const { registerSim } = await import('@twincore/orchestrator-svc/src/sim.js');
await registerSim(app, ctx);
const { registerPortal } = await import('@twincore/admin-svc/src/portal.js');
await registerPortal(app, ctx);
const { registerFuse } = await import('@twincore/dms-svc/src/fuse.js');
await registerFuse(app, ctx);
const { registerDashboards } = await import('@twincore/admin-svc/src/dashboards.js');
await registerDashboards(app, ctx);
await registerRegistry(app, ctx);
await registerIngest(app, ctx);
await registerDms(app, ctx);
await registerRules(app, ctx);
await registerOrchestrator(app, ctx);
await registerAudit(app, ctx);
await registerAdmin(app, ctx);

// ---------------- simulators (§4.2 `simulators`; TS in-process per ADR-0002) ----------------
const topic = (kind: string) => `tw.${world.tenant_id}.${world.workspace_id}.${kind}`;
const stationIds = world.entities.filter((e) => e.types.some((t) => ['port.TideStation', 'port.MetStation'].includes(t))).map((e) => e.entity_id);
const vesselIds = world.entities.filter((e) => e.entity_id.startsWith('twn-vsl-')).map((e) => e.entity_id);
const craneIds = world.entities.filter((e) => e.entity_id.startsWith('twn-qc-')).map((e) => e.entity_id);
const gateIds = world.entities.filter((e) => e.entity_id.startsWith('twn-gate-')).map((e) => e.entity_id);
const corridorIds = world.entities.filter((e) => e.entity_id.startsWith('twn-corridor-')).map((e) => e.entity_id);

function samplePoint(entityId: string, channel: string, t: number): TelemetryPoint | null {
  const p = telemetry.latest(entityId, channel);
  if (!p) return null;
  return p;
}

// Fast tick (2 s): AIS + station telemetry + active cranes.
setInterval(() => {
  const t = clock.nowMs();
  const mode = clock.state().mode;
  const dm: DataMode = 'SIMULATED';
  // AIS
  const ais = vesselIds.map((id) => {
    const st = vesselStateAt(world, id, t);
    return { entity_id: id, name: stores.entities.get(id)?.display_name, ...st, pos: st.pos, data_mode: dm };
  });
  push('ais', { t: new Date(t).toISOString(), mode, vessels: ais });
  bus.publish(topic('telemetry'), 'ais.batch', { count: ais.length, data_mode: dm, source_id: 'sim://ais-replay', ingested_at: new Date().toISOString() });

  // Stations
  const stationPoints: TelemetryPoint[] = [];
  for (const id of stationIds) {
    for (const ch of channelsFor(id)) {
      const p = samplePoint(id, ch, t);
      if (p) stationPoints.push(p);
    }
  }
  // Active cranes only (vessel alongside)
  for (const id of craneIds) {
    for (const ch of channelsFor(id)) {
      const p = samplePoint(id, ch, t);
      if (p) stationPoints.push(p);
    }
  }
  push('telemetry', { t: new Date(t).toISOString(), mode, points: stationPoints });
  bus.publish(topic('telemetry'), 'telemetry.batch', { count: stationPoints.length, data_mode: dm, source_id: 'sim://sensors', ingested_at: new Date().toISOString() });
}, 2000);

// Slow tick (10 s): berth/yard/gate/corridor states + port calls.
setInterval(() => {
  const t = clock.nowMs();
  const mode = clock.state().mode;
  const points: TelemetryPoint[] = [];
  for (const id of [...gateIds, ...corridorIds]) {
    for (const ch of channelsFor(id)) {
      const p = samplePoint(id, ch, t);
      if (p) points.push(p);
    }
  }
  for (const e of world.entities) {
    if (e.entity_id.startsWith('twn-berth-') || e.entity_id.startsWith('twn-yard-')) {
      for (const ch of channelsFor(e.entity_id)) {
        const p = samplePoint(e.entity_id, ch, t);
        if (p) points.push(p);
      }
    }
  }
  push('telemetry-slow', { t: new Date(t).toISOString(), mode, points });
  const calls = world.calls
    .filter((c) => c.etd > t - 48 * 3600_000 && c.eta < t + 48 * 3600_000)
    .map((c) => ({ ...c, status: callStatusAt(c, t) }));
  push('port-calls', { t: new Date(t).toISOString(), mode, calls });
}, 10_000);

// Gate events (~ Poisson thinning on the demand curve) — feeds the Kafka-connector story.
setInterval(() => {
  const t = clock.nowMs();
  const perSec = Math.max(0.005, gateDemand(t) / 3600);
  if (Math.random() < perSec * 5) {
    const lane = gateIds[Math.floor(Math.random() * gateIds.length)];
    const truck = world.entities.filter((e) => e.entity_id.startsWith('twn-trk-'))[Math.floor(Math.random() * 40)];
    const evt = {
      lane_id: lane, truck_id: truck?.entity_id,
      plate_masked: maskPlate(String(truck?.properties.plate ?? 'MH 00 XX 0000'), 'operator'),
      direction: Math.random() > 0.45 ? 'in' : 'out',
      ts: new Date(t).toISOString(), data_mode: 'SIMULATED' as DataMode, source_id: 'sim://gate-events', ingested_at: new Date().toISOString(),
    };
    push('gate-events', evt);
    bus.publish(topic('telemetry'), 'gate.event', evt);
  }
}, 5000);
function gateDemand(t: number): number {
  const hr = ((t + 5.5 * 3600_000) / 3600_000) % 24;
  return 40 + 210 * (Math.exp(-((hr - 10.5) ** 2) / 8) * 0.9 + Math.exp(-((hr - 20) ** 2) / 6) * 0.7);
}

// Clock heartbeat to WS (drives the global time scrubber).
setInterval(() => push('clock', clockView()), 2000);
clock.onChange(() => push('clock', clockView()));

// ---------------- boot ----------------
await app.listen({ port: PORT, host: '0.0.0.0' });
ctx.audit({ actor: 'system', actor_role: 'platform-admin', action: 'platform.boot', object_type: 'platform', object_id: SEED });
// eslint-disable-next-line no-console
console.log(`
  IA TwinCore  —  demo profile (single host)
  ─────────────────────────────────────────────
  Console      http://localhost:${PORT}/            (after viz-web build; dev: http://localhost:5173)
  API          http://localhost:${PORT}/api/v1/platform/info
  Health       http://localhost:${PORT}/readyz
  Metrics      http://localhost:${PORT}/metrics
  WebSocket    ws://localhost:${PORT}/ws
  Workspace    ${world.workspace_id}   entities=${stores.entities.size}  relationships=${stores.relationships.size}  calls=${world.calls.length}
  Seed         ${SEED}  (deterministic)
`);
