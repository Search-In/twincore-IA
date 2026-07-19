/**
 * Vercel serverless entry — boots the full TwinCore platform app (all service
 * plugins, deterministic Sagarpur world) once per warm instance and forwards
 * every request to it (vercel.json rewrites /api/*, /ngsi-ld/*, /metrics,
 * /healthz, /readyz here; the SPA is served statically from apps/viz-web/dist).
 *
 * Serverless deltas vs demo-lite, by construction:
 *  - no WebSocket upgrades → the console falls back to /api/v1/live/snapshot polling;
 *  - no simulator timers → periodic frames are derived on demand from the clock;
 *  - in-memory state is per-instance and resets on cold start (seed re-derives
 *    the identical world); backups write to the writable tmp dir.
 *
 * `./_bundle/platform.mjs` is generated at build time by tools/build-vercel-func.mjs.
 */

let appPromise;

export default async function handler(req, res) {
  appPromise ??= (async () => {
    process.env.TWINCORE_BACKUP_DIR ??= '/tmp/twincore-backups';
    const { createPlatformApp } = await import('./_bundle/platform.mjs');
    const { app } = await createPlatformApp({ serveStatic: false, websocket: false, profile: 'vercel-serverless' });
    await app.ready();
    return app;
  })();
  const app = await appPromise;
  app.server.emit('request', req, res);
}
