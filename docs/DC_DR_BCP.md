# DC-DR & BCP Design (FR-OPS-001, D1-4)

Rendered in-product at **Admin → Ops → DC-DR & BCP**. Aligned to the on-India-soil
DC hosting narrative; provider names are a deployment decision (§25).

## 1. Topology

```
        ┌────────────────── Primary DC (India) ──────────────────┐
        │  Kong ⇄ platform services (K8s, HA per deploy/helm)    │
        │  PostgreSQL 16 + Timescale + PostGIS  ── streaming ────┼───► DR replica (hot standby)
        │  MinIO (objects/backups)              ── site repl ────┼───► DR MinIO
        │  Kafka/Redpanda                       ── MirrorMaker ──┼───► DR mirror
        │  Keycloak (realm export nightly)                       │
        └────────────────────────────────────────────────────────┘
                     DNS / GSLB failover (health-probed)
        ┌────────────────── DR site (India) ─────────────────────┐
        │  Warm standby: replicas + scaled-to-zero services      │
        └────────────────────────────────────────────────────────┘
```

## 2. Stated targets and rationale

| Target | Value | Rationale |
|---|---|---|
| RPO | ≤ 15 min | Postgres streaming replication (async, seconds-lag typical) + MinIO continuous site replication + Kafka mirroring; 15 min is the conservative envelope including WAL archive gaps |
| RTO | ≤ 4 h | Warm-standby promotion (replica promote + service scale-up + DNS cutover + smoke tests) rehearsed via runbook below; 4 h includes decision time and data verification |

## 3. Backup schedule

| Artifact | Cadence | Retention |
|---|---|---|
| Postgres full (pg_basebackup) | nightly | 14 days |
| WAL archive | continuous | 14 days |
| MinIO buckets (objects, 3D, docs, exports) | continuous replication + weekly snapshot | 8 weeks |
| Keycloak realm export | nightly | 30 days |
| Audit ledger export (JSONL, hash-chained) | nightly | ≥ 180 days (CERT-In posture, FR-API-007) |

Restore-test cadence: **monthly drill**, plus before every major release. The demo
profile compresses this into the live `make restore-drill` (validation restore +
smoke assertions + signed report) — the same drill logic, laptop-scale.

## 4. Failover runbook (summary; full steps in Ops → Resilience)

1. Declare incident (2-person rule), freeze writes at gateway (Kong kill-switch route).
2. Verify DR replica lag (< RPO) — `pg_stat_replication` / MinIO replication status.
3. Promote Postgres replica; scale DR services from zero (helm values `drPromote=true`).
4. Re-point GSLB/DNS; TTL pre-lowered to 60 s during incidents.
5. Smoke: `twinctl demo-check` against DR endpoint; audit-chain verify.
6. Declare service restored; begin failback planning (reverse replication).

## 5. BCP beyond DC failure

| Scenario | Response |
|---|---|
| Single-service crash | K8s restarts; /readyz gates traffic; alert via Ops sentinels |
| Store corruption | Point-in-time recovery from WAL; audit chain re-verified after restore |
| Evaluation-room failure (demo) | demo-lite is single-binary + deterministic seed: any laptop restores identical state in < 5 min (`make demo-reset`) |
| Security incident | CERT-In-aligned incident template (Shield → Compliance) + SIEM stream preserved ≥ 180 d |

## 6. Demo-profile note (honesty)

The demo runs single-host. This document plus `deploy/helm` (lintable) and the live
backup/restore drill are the evidence that the DR design is real engineering, not
slideware; full DR wiring is a deployment-phase activity (§2 scale profile).
