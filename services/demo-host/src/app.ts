/**
 * Platform app factory (ADR-0002). Builds the single-process TwinCore runtime —
 * every service plugin on one Fastify instance against one PlatformContext —
 * without binding a port or starting the simulator timers, so the same app can
 * boot as a long-lived host (main.ts: demo-lite) or per-invocation inside a
 * serverless function (api/index.mjs: Vercel). Compose profile splits these
 * same plugins across containers behind Kong; the API surface is identical.
 */

import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildWorld, channelsFor, ROLES, type AuditRecord, type DataMode, type RoleId,
} from '@twincore/shared';
import {
  createBus, createClock, createTelemetry, resolveActor,
  type PlatformContext, type Stores,
} from '@twincore/platform-core';
import { appendRecord, registerAudit } from '@twincore/audit-svc';
import { registerRegistry } from '@twincore/registry-svc';
import { registerIngest } from '@twincore/ingest-svc';
import { registerDms } from '@twincore/dms-svc';
import { registerRules } from '@twincore/rules-svc';
import { registerOrchestrator } from '@twincore/orchestrator-svc';
import { registerAdmin } from '@twincore/admin-svc';
import { seedPlatform } from './seed-platform.js';
import { clockFrame, SNAPSHOT_CHANNELS } from './frames.js';

export interface PlatformAppOptions {
  /** Serve the viz-web build + SPA fallback (off in serverless — CDN owns static). */
  serveStatic?: boolean;
  /** Register @fastify/websocket and the /ws hub (off in serverless — no upgrades). */
  websocket?: boolean;
  profile?: string;
}

export interface PlatformApp {
  app: FastifyInstance;
  ctx: PlatformContext;
}

export async function createPlatformApp(opts: PlatformAppOptions = {}): Promise<PlatformApp> {
  const { serveStatic = true, websocket: wantWs = true, profile = 'demo-lite' } = opts;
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

  // WS hub (push is a fan-out no-op until a client connects; harmless without WS)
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
  if (wantWs) await app.register(websocket);

  const __dirname = dirname(fileURLToPath(import.meta.url));
  const webDist = join(__dirname, '../../../apps/viz-web/dist');
  if (serveStatic && existsSync(webDist)) {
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
    profile,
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

  // Live-channel snapshot (WS-less transports: serverless profile, restrictive
  // proxies). Serves the same frames the simulator timers push over /ws.
  app.get<{ Querystring: { channels?: string } }>('/api/v1/live/snapshot', async (req) => {
    const wanted = (req.query.channels ?? 'clock').split(',').map((s) => s.trim()).filter(Boolean);
    const frames: Record<string, unknown> = {};
    for (const ch of wanted) {
      const build = SNAPSHOT_CHANNELS[ch as keyof typeof SNAPSHOT_CHANNELS];
      if (build) frames[ch] = build(ctx);
    }
    return { t_emit: Date.now(), transport: 'poll', frames };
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
  app.get('/api/v1/clock', async () => clockFrame(ctx));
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
    push('clock', clockFrame(ctx));
    return clockFrame(ctx);
  });

  // ---------------- websocket ----------------
  if (wantWs) {
    app.register(async (scoped) => {
      scoped.get('/ws', { websocket: true }, (conn) => {
        const client: WsClient = { socket: conn, channels: new Set(['clock']) };
        wsClients.add(client);
        conn.send(JSON.stringify({ channel: 'hello', t_emit: Date.now(), payload: { clock: clockFrame(ctx), product: stores.tenants.get(world.tenant_id)?.theme.product_name } }));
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
  }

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

  // Clock changes always broadcast (timers add the heartbeat in the host profile).
  clock.onChange(() => push('clock', clockFrame(ctx)));

  return { app, ctx };
}
