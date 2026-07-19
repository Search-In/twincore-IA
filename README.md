# IA TwinCore — Enterprise Digital Twin Platform (Template Edition + Port Accelerator Pack)

A horizontal, general-purpose digital twin platform — comparable in architecture and
workflow patterns to AWS IoT TwinMaker, Bentley iTwin, and Azure Digital Twins —
owned and branded by Intelligent Assist, shipped with a **Port Accelerator Pack**
(fictional "Sagarpur Port" demo workspace).

> **Positioning (§0.2, enforced in code):** template-first framing; honest open-source
> credits (in-product SBOM/Credits screen); no fabricated deployment history; every
> KPI labelled with its DATA_MODE and assumptions; a persistent LIVE/CACHED/SIMULATED
> provenance banner on every screen.

## Quick start

```bash
cd twincore
make build       # one-time: npm install + SPA build
make demo-lite   # http://localhost:4400 — seeded Sagarpur Port, offline-safe
make demo-check  # green/red readiness table
```

Full instructions, golden-path script, and troubleshooting: **`docs/RUNBOOK.md`**.

### Deploy a shareable demo (Vercel)

```bash
npx vercel   # static SPA + one serverless function running the full platform
```

Zero-config via the committed `vercel.json`. Serverless deltas (no WS → HTTP
polling with in-banner disclosure, per-instance ephemeral state): **`docs/DEPLOY_VERCEL.md`**.

## What's inside

| Area | Where | Spec |
|---|---|---|
| Twin Registry, TDL ontologies, knowledge graph, NGSI-LD/DTDL/TwinMaker converters | `services/registry-svc`, `packages/shared/src/tdl` | §5 |
| Connectors (MQTT/OPC UA/Kafka/AIS/HTTP/files), schema registry, DLQ, broker console | `services/ingest-svc` | §6–7 |
| GIS/BIM fusion, revision ledger, geo-registration, NGP-2022 register, DMS | `services/dms-svc` | §6.6, §8 |
| Console: map, 3D scenes + composer, dashboards, graph explorer, replay clock | `apps/viz-web` | §9 |
| Simulation: 6 port scenario types, runs + CIs, assumptions register, workflows | `services/orchestrator-svc`, `services/sim-svc` (SimPy) | §10 |
| Rules, alerts, issues | `services/rules-svc` | §11 |
| API portal, keys, rate limits, webhooks, OWASP matrix | `services/admin-svc/src/portal.ts`, `gateway/kong` | §12 |
| Shield: RBAC, DPDP, zones & conduits, hash-chained audit, SIEM | `services/audit-svc` | §13 |
| Ops: health, DC-DR/BCP drill, storage tiers, benchmarks | `services/admin-svc` | §14, §19 |
| Multi-tenancy, white-label, entitlements, template gallery, SBOM | `services/admin-svc` | §16–17 |
| Runtime profiles: demo-lite (single process) / compose (full stack) / helm (scale) / vercel (serverless demo) | `Makefile`, `docker-compose.yml`, `deploy/helm`, `vercel.json` | §2, ADR-0002 |

## Documentation

`docs/`: RUNBOOK · DEMO_SCRIPT · D1_TRACEABILITY · SECURITY_MODEL · DC_DR_BCP ·
ASSUMPTIONS · BENCHMARK_REPORT · RED_TEAM_BANK · BACKLOG · SLICE_CONTRACT · ADR/

## Honesty gates (they are code, §24.5)

- CI deny-list scan: no real client/port names, no "guaranteed", no unlabelled "% improvement".
- DATA_MODE stamp on every measurement payload; banner primitive on every screen.
- Simulated KPIs carry assumption ids; scenario reports embed the register.
- Standards matrix rows are In / Partial / ROADMAP — no gray claims.

All demo content is fictional. "Sagarpur Port" and "Meridian Heavy Industries" are
invented names; geographic coordinates point at open sea.
