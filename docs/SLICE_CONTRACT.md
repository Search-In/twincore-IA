# TwinCore Slice Engineering Contract

Read this fully before writing code. It is the binding contract for every vertical
slice. The build spec is `../IA_TwinCore_Platform_Build_Spec.md` (repo parent dir) —
your slice prompt names the sections you own.

## Repository facts

- Monorepo root: `twincore/`. npm workspaces; all deps hoisted to root `node_modules`.
- Server: TypeScript Fastify plugins run by `services/demo-host/src/main.ts` (tsx, ESM).
  One `PlatformContext` (see `packages/platform-core/src/context.ts`) is passed to every
  `registerXxx(app, ctx)` plugin. In-memory stores in `ctx.stores` are pre-seeded
  (`services/demo-host/src/seed-platform.ts`) — extend the seed only inside your own files.
- UI: `apps/viz-web` — React 18 + Vite + **Cloudscape Design System** + react-router v6.
  Routes are already registered in `src/routes.tsx` and lazy-load YOUR page files.
- Shared types: `@twincore/shared` (`packages/shared/src/`) — Entity, TwinCard, RuleDef,
  Scenario, SceneDef, DashboardDef, ROLES, maskPlate, world/signals, etc. Use them;
  add new cross-slice types ONLY if truly shared (rare — prefer slice-local types).

## Hard rules (violations fail review)

1. **File ownership.** Touch ONLY the files/directories your prompt assigns. Never edit:
   `routes.tsx`, `nav.ts`, `AppShell.tsx`, `main.ts` (demo-host), `package.json` (any),
   another slice's pages, `seed-platform.ts`, or shared components. If you believe a
   shared file must change, note it in your final report instead of editing.
2. **No new npm dependencies.** The dependency set is frozen: react, react-router-dom,
   @cloudscape-design/* (components, board-components, collection-hooks, design-tokens,
   global-styles), three, uplot, zustand, fastify, ulid. Python slices: fastapi, uvicorn,
   simpy only.
3. **INV-1 DATA_MODE**: every API payload carrying measurements includes
   `data_mode: 'LIVE'|'CACHED'|'SIMULATED'` + `source_id` + `ingested_at`. Every UI
   widget showing measurement data renders a DATA_MODE Badge (green=LIVE, blue=CACHED,
   orange `severity-medium`=SIMULATED). Simulated KPIs additionally show assumption-id
   chips (grey Badges like `A-003`).
4. **Single clock**: never use `new Date()`/`Date.now()` for *platform/business time* in
   viz-web. Use `usePlatformClock()` / `useLive((s) => s.clock)` from `src/state/live.ts`.
   (`Date.now()` is fine for pure UI concerns like animation deltas and latency pings.)
5. **API-first (INV-6)**: UI calls go through `api` from `src/api/client.ts` (relative
   `/api/v1/...` paths only). No absolute URLs, no direct service calls.
6. **AuthZ**: server routes guard with
   `{ preHandler: requirePermission(ctx, '<resource>.<read|write>') }` and use
   `actorOf(req, ctx)` for the acting user. Mutations call `ctx.audit({...})`.
   Follow `services/registry-svc/src/index.ts` — it is the exemplar.
7. **Honesty gates**: no invented customers/logos/metrics; no baseline-improvement
   claims; simulated content is labelled; roadmap features say ROADMAP explicitly.
   Never write the word "guaranteed" or unlabelled "% improvement" in seed/UI copy.
   The fictional port is "Sagarpur Port"; vendor of fictional cranes is
   "Meridian Heavy Industries". No real client or port names anywhere.
8. **D1 traceability**: keep the `D1-x` / FR-xxx tags from your spec sections in a
   header comment of each module you write.

## UI quality bar (this is what "industry console, not vibe-coded" means)

- Use Cloudscape components for EVERYTHING: `ContentLayout` + `Header` page skeleton,
  `Table` (with `header`, `counter`, `filter` where useful), `Container`, `ColumnLayout`,
  `SpaceBetween`, `Cards`, `Wizard`, `Form`/`FormField`, `Modal`, `Flashbar`, `Tabs`,
  `Badge`/`StatusIndicator`, `KeyValuePairs`, `PropertyFilter`, `CodeEditor`-style
  `<pre className="twc-mono">` blocks for payloads. Do not hand-roll styled divs when a
  Cloudscape component exists. No emoji anywhere. No lorem ipsum. En-dash typography.
- Density: professional console density (AWS console feel). Page header (`variant="h1"`)
  with a one-sentence `description` that a demo narrator can read aloud.
- Empty states teach: "No connectors yet — add your first source" pattern with a CTA
  (FR-VIZ-002).
- Loading states: `Spinner` or Table `loading` prop. Errors: `StatusIndicator type="error"`
  with the API message.
- Reuse shell components: `KpiTile`, `TimeseriesChart` (uPlot), `TwinCardPanel` is opened
  by calling `useSelection.getState().select(entityId)` (or the `useSelection` hook) —
  do that whenever the user clicks an entity anywhere.
- Dark mode is default; verify your surface reads well in both (Cloudscape handles it if
  you avoid hard-coded colors; the accent palette for charts/canvas: #0972d3 blue,
  #037f0c green, #ff9900 orange, #d13212 red, #7d2e68 purple, #0d7d87 teal).
- Numbers: `toLocaleString('en-IN')`; timestamps rendered in IST via
  `toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false, ... })`.

## Server pattern (copy registry-svc)

```ts
export async function registerThing(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  app.get('/api/v1/things', { preHandler: requirePermission(ctx, 'things.read') }, async (req) => ({
    total: ..., items: [...],
  }));
  app.post<{ Body: CreateThing }>('/api/v1/things', { preHandler: requirePermission(ctx, 'things.write') }, async (req, reply) => {
    // DTO whitelist — never spread req.body into stores (OWASP API-3)
    const actor = actorOf(req, ctx);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'thing.create', object_type: 'thing', object_id: id, ip: actor.ip });
    ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'thing.created', { id });
    return reply.code(201).send(thing);
  });
}
```

Live pushes to UI: `ctx.push('<channel>', payload)`; UI side:
`liveBus.on('<channel>', handler)` from `src/state/live.ts`. Existing channels:
`clock`, `ais`, `telemetry`, `telemetry-slow`, `port-calls`, `gate-events`, `audit`.
Add new channels freely (they are subscribe-based).

Deterministic world data: `ctx.world` (entities/relationships/calls/layers/routes),
signal sampling via `ctx.telemetry.latest/history`. Vessel kinematics:
`vesselStateAt(ctx.world, id, tMs)` from `@twincore/shared`.

## Verification before you finish (mandatory)

```bash
cd twincore
npx tsc -p apps/viz-web/tsconfig.json --noEmit          # UI typecheck
npx vite build --config apps/viz-web/vite.config.ts     # run from apps/viz-web
pkill -f "tsx services/demo-host" ; npx tsx services/demo-host/src/main.ts &  # boots clean
curl -s localhost:4400/readyz                            # then curl YOUR endpoints
```

Boot the server, curl every endpoint you added (happy path + one 4xx), and load your
pages via the dev server if needed (`npm run demo:web`). A slice that breaks boot,
typecheck, or build is not done. Kill any server you started when finished.

Your final report: files created, endpoints added (with sample curl), UI routes
completed, deviations/notes, and anything you had to leave as an honest ROADMAP stub.
