# IA TwinCore — demo-profile entry points (§4.3, §23.2)
# Two profiles:
#   demo-lite : zero-dependency single Node process + built SPA (this machine, offline-safe)
#   demo      : full docker-compose stack (Timescale/PostGIS, Kafka, Keycloak, Kong, MinIO, Grafana, Mosquitto)

SHELL := /bin/bash
COMPOSE := $(shell docker compose version >/dev/null 2>&1 && echo "docker compose" || echo "docker-compose")
.PHONY: demo-up demo-lite demo-seed demo-check demo-reset demo-down build web-dev server-dev \
        backup restore-drill bench-ingest typecheck test lint compose-lint sim-svc

# ---------- demo-lite (recommended for evaluation rooms; offline-safe) ----------

build:
	npm install --no-audit --no-fund
	npm run build --workspace apps/viz-web

demo-lite: ## boot the single-host platform (serves console at :4400)
	-@pkill -f "tsx services/demo-host" 2>/dev/null; lsof -ti :$${TWINCORE_PORT:-4400} 2>/dev/null | xargs kill 2>/dev/null; sleep 1
	npx tsx services/demo-host/src/main.ts

server-dev:
	npx tsx watch services/demo-host/src/main.ts

web-dev:
	npm run dev --workspace apps/viz-web

sim-svc: ## optional SimPy engine (engine=simpy instead of ts-des)
	cd services/sim-svc && python3 -m venv .venv 2>/dev/null; \
	cd services/sim-svc && ./.venv/bin/pip install -q -r requirements.txt && \
	./.venv/bin/uvicorn app:app --port 8001

# ---------- compose profile (full topology; requires Docker + image pulls) ----------

demo-up:
	$(COMPOSE) --profile core --profile viz up -d
	@echo "Gateway (Kong):  http://localhost:8000   Console: http://localhost:4400"

demo-down:
	$(COMPOSE) --profile core --profile viz --profile sim --profile obs down

compose-lint:
	$(COMPOSE) config --quiet && echo "docker-compose.yml: OK"

# ---------- demo lifecycle ----------

demo-seed: ## seeding is deterministic and automatic at boot (TWINCORE_SEED); this re-runs it
	@echo "Seed is applied at boot from TWINCORE_SEED (default sagarpur-2026)."
	@echo "To reseed: restart with a different TWINCORE_SEED value."

demo-check: ## §FR-OPS-004 readiness table (run the morning of any evaluation)
	npx tsx tools/twinctl/src/main.ts demo-check

demo-reset: ## §23.2 — return to seeded state (<5 min; demo-lite: restart re-derives everything)
	-pkill -f "tsx services/demo-host" 2>/dev/null || true
	rm -rf data/runtime data/backups
	@echo "State cleared. Run 'make demo-lite' — deterministic seed restores identical world."

# ---------- BCP / bench (§14, §19) ----------

backup: ## FR-OPS-002 — snapshot to data/backups via the running platform
	curl -s -X POST localhost:4400/api/v1/ops/backup -H 'x-demo-role: platform-admin' | npx tsx -e "process.stdin.on('data',d=>console.log(JSON.stringify(JSON.parse(d),null,2)))" 2>/dev/null || curl -s -X POST localhost:4400/api/v1/ops/backup -H 'x-demo-role: platform-admin'

restore-drill: ## FR-OPS-002 — live BCP drill with signed report
	curl -s -X POST localhost:4400/api/v1/ops/restore-drill -H 'x-demo-role: platform-admin'

bench-ingest: ## §19 run (a): sustained ingest benchmark against the live bus
	npx tsx bench/ingest-bench.ts

# ---------- quality gates ----------

typecheck:
	npx tsc -p apps/viz-web/tsconfig.json --noEmit

test:
	npx vitest run

lint:
	@echo "ESLint config ships in CI image; local: npx eslint . (if installed)"
