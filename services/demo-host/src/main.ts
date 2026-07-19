/**
 * demo-host — single-process demo-profile runtime (ADR-0002).
 * Boots the platform app (app.ts) as a long-lived host: serves the viz-web
 * build, runs the deterministic simulators on the platform clock, and exposes
 * /ws for live UI channels. The serverless profile (api/index.mjs) boots the
 * same app without timers or port binding; the API surface is identical.
 */

import { createPlatformApp } from './app.js';
import { startSimulators } from './simulators.js';

const PORT = parseInt(process.env.TWINCORE_PORT ?? '4400', 10);

const { app, ctx } = await createPlatformApp({ serveStatic: true, websocket: true, profile: 'demo-lite' });

startSimulators(ctx);

// ---------------- boot ----------------
await app.listen({ port: PORT, host: '0.0.0.0' });
ctx.audit({ actor: 'system', actor_role: 'platform-admin', action: 'platform.boot', object_type: 'platform', object_id: ctx.seed });
// eslint-disable-next-line no-console
console.log(`
  IA TwinCore  —  demo profile (single host)
  ─────────────────────────────────────────────
  Console      http://localhost:${PORT}/            (after viz-web build; dev: http://localhost:5173)
  API          http://localhost:${PORT}/api/v1/platform/info
  Health       http://localhost:${PORT}/readyz
  Metrics      http://localhost:${PORT}/metrics
  WebSocket    ws://localhost:${PORT}/ws
  Workspace    ${ctx.world.workspace_id}   entities=${ctx.stores.entities.size}  relationships=${ctx.stores.relationships.size}  calls=${ctx.world.calls.length}
  Seed         ${ctx.seed}  (deterministic)
`);
