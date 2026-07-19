# Deploying TwinCore to Vercel (serverless demo profile)

The Vercel profile publishes the full demo-lite experience — console SPA + every
service plugin + the deterministic Sagarpur world — as a zero-install, shareable
URL. It complements (does not replace) the evaluation profiles: `demo-lite`
stays the recommended profile for evaluation rooms, `compose`/`helm` for full
topology.

## Deploy

```bash
npx vercel        # or: push to Git and "Import Project" at vercel.com
```

No configuration is needed beyond the committed `vercel.json`:

| Piece | What Vercel does |
|---|---|
| `buildCommand` | `npm run build:web` (Vite SPA) + `npm run build:vercel-func` (esbuild-bundles `services/demo-host/src/app.ts` → `api/_bundle/platform.mjs`; the workspaces ship TS source, so the function is pre-bundled) |
| `outputDirectory` | `apps/viz-web/dist` served from the CDN, with an SPA fallback rewrite to `index.html` |
| `api/index.mjs` | one serverless function booting the whole platform (all service plugins on one Fastify instance) once per warm instance; rewrites route `/api/*`, `/ngsi-ld/*`, `/metrics`, `/healthz`, `/readyz` to it |

Optional environment variables (Project → Settings → Environment Variables):
`TWINCORE_SEED` (default `sagarpur-2026`), `LOG_LEVEL` (default `warn`),
`TWINCORE_BACKUP_DIR` (default `/tmp/twincore-backups`).

## What changes on serverless — honest deltas (§0.2 applies to ops too)

Vercel functions are request-scoped: no WebSocket upgrades, no background
timers, no durable local state. The platform degrades by construction, and the
console says so:

- **Live channels.** `/ws` is unavailable, so the console's LiveBus falls back
  to polling `GET /api/v1/live/snapshot` (~3 s) for the periodic channels
  (`clock`, `ais`, `telemetry`, `telemetry-slow`, `port-calls`). Frames are
  derived on demand from the deterministic world at the platform clock's
  instant — the same builders the demo-lite simulators push over WS. The
  provenance banner discloses the transport: **“live channel: HTTP polling”**.
- **Event channels.** Push-only channels (`alerts`, `audit`, `sim-progress`,
  `connectors`, backfill/drill progress) do not stream; their pages still load
  current state over REST. Rule-engine passes and wizard-wired connector ticks
  run only while an instance is actively handling requests.
- **State is per-instance and ephemeral.** Cold starts re-derive the identical
  seeded world (`TWINCORE_SEED`), so all read paths are stable. Mutations
  (created rules, wired connectors, sim runs, role switches, replay clock) live
  in one instance's memory: they survive while warm, are not shared across
  concurrent instances, and vanish on cold start. Fine for a guided demo pass;
  not a persistence story.
- **Backups** write to `TWINCORE_BACKUP_DIR` (`/tmp` — ephemeral). The DC-DR
  drill remains demonstrable but its artifacts do not persist.

## Local parity check

`make demo-lite` remains byte-for-byte the same platform (it now boots the same
`createPlatformApp()` factory with WS + simulators + static serving enabled).
To exercise the exact serverless entry locally:

```bash
npm run build:web && npm run build:vercel-func
node -e "import('node:http').then(({createServer}) => import('./api/index.mjs').then((m) => createServer((q,s)=>m.default(q,s)).listen(4499, () => console.log('serverless sim on :4499'))))"
curl localhost:4499/api/v1/live/snapshot?channels=clock,ais
```
