# sim-svc — SimPy simulation workers (engine parity)

Real SimPy 4 discrete-event models for `port.berth_allocation` and
`port.monsoon_disruption` (FR-SIM-002, D1-2). The orchestrator probes
`GET /healthz` (300 ms budget) before each eligible run and POSTs the run spec
to `POST /run`; when this service is not running, runs execute on the
in-process TypeScript `ts-des` models instead — a run never fails because
Python is down. Responses return per-replication KPI samples so mean/CI95 are
computed identically for both engines.

## Run

```bash
cd services/sim-svc
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --port 8001
```

Override the URL the orchestrator probes with `TWINCORE_SIMPY_URL`
(default `http://127.0.0.1:8001`).

## Smoke test

```bash
curl -s localhost:8001/healthz
curl -s -X POST localhost:8001/run -H 'content-type: application/json' -d '{
  "scenario_type_id": "port.berth_allocation",
  "parameters": {"arrival_mode": "poisson", "arrival_rate_per_day": 8},
  "seed": 4211, "replications": 5, "horizon_hours": 96,
  "berths": [{"berth_id": "twn-berth-b1", "length_m": 340, "draft_m": 14, "kind": "container"}]
}'
```

All outputs are stamped SIMULATED and carry the scenario's assumption ids on
the orchestrator side (INV-1).
