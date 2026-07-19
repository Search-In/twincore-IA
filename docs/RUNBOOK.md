# IA TwinCore — RUNBOOK

**Cold-handover acid test (§0.3):** a person who has never seen this system stands up
the demo stack and runs the golden path using only this document.

## 0. Prerequisites

| Requirement | Version | Check |
|---|---|---|
| Node.js | ≥ 20.19 (22 LTS recommended) | `node --version` |
| npm | ≥ 10 | `npm --version` |
| Python (optional, SimPy engine) | 3.12+ | `python3 --version` |
| Docker (optional, full-stack profile) | 24+ with compose | `docker-compose version` |

No internet is required at demo time (offline mode, §23.2). Internet is required once
for `npm install`.

## 1. Demo-lite profile (recommended — single process, laptop/on-prem)

```bash
cd twincore
make build        # npm install + SPA build (one-time, needs internet)
make demo-lite    # boots platform at http://localhost:4400
```

Open **http://localhost:4400** — the console loads with the seeded fictional
**Sagarpur Port** workspace (deterministic seed `sagarpur-2026`).

Optional SimPy engine (scenario runs then report `engine: simpy`):

```bash
make sim-svc      # FastAPI + SimPy on :8001; platform auto-detects it
```

## 2. Morning-of-demo readiness (§FR-OPS-004)

```bash
make demo-check   # green/red table across ~24 platform endpoints
```

All rows must be PASS. A FAIL row names the exact endpoint to investigate.

## 3. Golden-path demo

Follow `docs/DEMO_SCRIPT.md` step by step (each step lists its URL, narration line,
and fallback). Total ~25 minutes.

Quick URL list:

| Step | Surface | URL |
|---|---|---|
| 1 | Port Overview + DATA_MODE banner | / |
| 2 | Map, live AIS, twin card | /map |
| 3 | Connector Wizard (MQTT live-wire) | /connectors/wizard |
| 4 | Fusion Inspector (BIM+GIS+OT on one twin) | /fuse/inspector |
| 5 | Graph Explorer (500 m of Berth 4) | /graph |
| 6 | Time scrubber replay ×60 | bottom bar, any screen |
| 7 | Scenario Studio → Monsoon chain | /simulate |
| 8 | Developer portal: key → call → limit → audit | /portal |
| 9 | Shield: RBAC/DPDP/audit/SIEM/zones | /shield/rbac … |
| 10 | Backup + restore drill | /ops/backup |
| 11 | Standards matrix + Export center | /admin/standards, /admin/export |
| 12 | Template gallery → new workspace → theme flip | /admin/templates |

## 4. Reset between rehearsals (§23.2, < 5 min)

```bash
make demo-reset && make demo-lite
```

The world is a pure function of the seed — reset restores byte-identical state.

## 5. Full-stack compose profile (Timescale/Kafka/Keycloak/Kong/MinIO/Grafana)

```bash
cp .env.example .env
make demo-up          # profiles: core+viz; add sim/obs as needed
make compose-lint     # validates topology without booting
```

Zones & conduits (§13.4) are realized as four Docker networks (`ot-zone`,
`dmz-conduit`, `platform-zone`, `user-zone`). Show enforcement live:

```bash
docker network ls | grep twincore
docker network inspect twincore_ot-zone --format '{{range .Containers}}{{.Name}} {{end}}'
```

## 6. BCP drill (golden-path step 10, §FR-OPS-002)

```bash
make backup          # snapshot + sha256 manifest → data/backups/
make restore-drill   # parallel-validation restore + smoke tests → signed report
```

Both are also buttons on **Ops → Backup & Restore Drill**.

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| Console blank at :4400 | `make build` first (SPA must exist in apps/viz-web/dist) |
| Port 4400 busy | `TWINCORE_PORT=4500 make demo-lite` (UI dev proxy targets 4400 — prefer freeing the port) |
| WS banner shows "reconnecting" | server restarted; it reconnects with backoff automatically |
| Scenario runs slow | expected n=10 replications; reduce replications in the run dialog for rehearsal |
| `make demo-check` FAIL on one row | that service's slice failed to boot — check server console output |

## 8. Evaluation-day checklist

- [ ] `make demo-check` all green
- [ ] `docs/fallback/` clips + printed screenshots at hand (§23.3 — never ad-lib past a broken step)
- [ ] Projector test at 1080p (UI scaling 100%; dark theme reads best on projectors)
- [ ] Wi-Fi off once booted — offline mode is the demo posture
- [ ] Rehearse the DATA_MODE narration first (§23.1 step 1 — deliberately)
