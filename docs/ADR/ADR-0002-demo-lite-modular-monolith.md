# ADR-0002: demo-lite profile — modular monolith host + in-memory stores

Status: accepted · Date: 2026-07-19

## Context
§4.3 defines the demo profile as single-host docker-compose (Timescale, Kafka,
Keycloak, Kong, MinIO…). Evaluation rooms have bad Wi-Fi (§23.2) and the cold-
handover test (§0.3) must succeed on any laptop without image pulls.

## Decision
Add a THIRD runtime tier, demo-lite: every §4.2 Node service is a real, separately
packaged Fastify plugin (services/*-svc) composed into one process
(services/demo-host) against a PlatformContext port. Stores are in-memory behind
repository interfaces; telemetry history derives from the deterministic signal
engine, so LIVE/REPLAY/history are one code path. The compose profile (checked-in,
lintable docker-compose.yml) retains the full §4.2 topology; scale profile = Helm.
Simulators run in-process (TS) in demo-lite; the Python MQTT fleet + SimPy engine
ship for the compose profile.

## Consequences
+ make demo-lite boots in seconds offline; deterministic reset < 5 min (§23.2).
+ Service boundaries stay real (per-package, own deps, standalone bootable).
- Postgres/Timescale/AGE adapters are compose-profile work items (BACKLOG); the
  API contracts are frozen now, which is what D1 scoring exercises.
