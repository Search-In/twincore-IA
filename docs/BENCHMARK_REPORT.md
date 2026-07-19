# Benchmark Report (§19 — the honest multi-TB claim architecture)

> **Standing claim discipline:** we never claim "we run multi-TB in this demo."
> We claim: the architecture is built for it, and here are measured numbers with
> the method attached. The demo rig is laptop-scale; the architecture and measured
> benchmarks are how we get to multi-TB — here is the method and the numbers.

## Method

| Run | What it measures | Where it runs | Status |
|---|---|---|---|
| (a) Sustained ingest | ≥ 25k msg/s for 10 min, edge→store, lag chart | demo hardware | harness ready (`bench/ingest-bench.ts`); executed per rehearsal — results append to `bench/RESULTS.json` |
| (b) Batch backfill | 100 GB CSV backfill, throughput curve, resumability | demo hardware (bounded window live on stage) | harness ready; demo shows a bounded live window |
| (c) 1 TB query p95 | p95 on compressed synthetic hypertables (Timescale continuous aggregates) | **rented hardware, once, before evaluation day** (§25 open item 5) | pending the rented-hardware window — this section auto-fills from the run artifact |

Environment, dataset generator parameters, and raw outputs are committed alongside
results; every number in this file traces to a `bench/RESULTS.json` entry (§24.8 —
unsupported numbers are bugs).

## Results

Populated from `bench/RESULTS.json` (also visible at Ops → Benchmarks). No numbers
are stated here until a run has produced them — that is the honesty gate working.

## Why the architecture scales (evidence links)

- Hypertables + compression + continuous aggregates: `services/ingest-svc/telemetry.ts`
  contract mirrors Timescale semantics; compose profile provisions TimescaleDB 2.x.
- Storage tiering hot → warm (compressed) → cold (Parquet/MinIO): Ops → Storage panel.
- Partitioning/retention per channel; horizontal scaling notes per service: `deploy/helm`.
- Kafka bus decouples ingest from consumers; consumer lag is observable (Broker Console).
