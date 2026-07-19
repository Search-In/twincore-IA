/**
 * Simulation run engine (§10, D1-2): scenario/assumption CRUD, queued runs with
 * n replications, KPI stats + 95% CIs, SIMULATED stamping + assumption ids.
 * FR-SIM-001 (scenario CRUD/clone/tag), FR-SIM-010 (deterministic runs, progress
 * streamed on 'sim-progress'), FR-SIM-020 (compare with CIs), FR-SIM-040
 * (assumptions register with status workflow). Engine parity: dispatches
 * berth_allocation / monsoon_disruption to the SimPy sim-svc when reachable
 * (engine 'simpy'), otherwise runs the TS DES models (engine 'ts-des') — a run
 * never fails because Python is down.
 */

import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import type { Assumption, Scenario, ScenarioType, SimRun } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';
import { runModel, simWindowStartMs, type TimelineEvent } from './models.js';

type Engine = 'simpy' | 'ts-des';

interface SimRunEx extends SimRun {
  engine: Engine;
  replications: number;
}

/** Student-t two-sided 97.5% quantiles by sample size n (df = n-1). */
const T_TABLE: Record<number, number> = {
  2: 12.706, 3: 4.303, 4: 3.182, 5: 2.776, 6: 2.571, 7: 2.447, 8: 2.365,
  9: 2.306, 10: 2.262, 11: 2.228, 15: 2.145, 20: 2.093, 25: 2.064, 30: 2.045,
};
function tQuantile(n: number): number {
  if (n <= 1) return 0;
  if (T_TABLE[n]) return T_TABLE[n];
  const keys = Object.keys(T_TABLE).map(Number).sort((a, b) => a - b);
  for (const k of keys) if (n <= k) return T_TABLE[k];
  return 1.96;
}

const PY_TYPES = new Set(['port.berth_allocation', 'port.monsoon_disruption']);
const PY_BASE = process.env.TWINCORE_SIMPY_URL ?? 'http://127.0.0.1:8001';

async function simpyReachable(): Promise<boolean> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 300);
    const res = await fetch(`${PY_BASE}/healthz`, { signal: ac.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export async function registerSim(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores, world } = ctx;
  const timelines = new Map<string, TimelineEvent[]>();
  const scope = { tenant_id: world.tenant_id, workspace_id: world.workspace_id };
  const simTopic = `tw.${world.tenant_id}.${world.workspace_id}.sim`;
  const NOW = (): string => new Date().toISOString();
  const notFound = (reply: { code(c: number): { send(b: unknown): unknown } }, what: string) =>
    reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `${what} not found` });
  const badRequest = (reply: { code(c: number): { send(b: unknown): unknown } }, message: string) =>
    reply.code(400).send({ statusCode: 400, error: 'Bad Request', message });

  /** Keep assumption.linked_scenarios consistent with scenario.assumption_ids. */
  function reindexAssumptionLinks(): void {
    for (const a of stores.assumptions.values()) {
      a.linked_scenarios = [...stores.scenarios.values()]
        .filter((s) => s.assumption_ids.includes(a.assumption_id))
        .map((s) => s.scenario_id);
    }
  }
  reindexAssumptionLinks();

  // ---------- Scenario types ----------
  app.get('/api/v1/sim/scenario-types', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: stores.scenarioTypes.size,
    items: [...stores.scenarioTypes.values()],
  }));

  // ---------- Scenarios (FR-SIM-001: CRUD + clone + tag) ----------
  interface ScenarioBody {
    name?: string; description?: string; scenario_type_id?: string;
    parameters?: Record<string, unknown>; spatial_inputs?: Record<string, unknown>;
    assumption_ids?: string[]; seed?: number; horizon_hours?: number; tags?: string[];
  }

  function validateScenarioBody(b: ScenarioBody, requireType: boolean): string | null {
    if (requireType) {
      if (!b.scenario_type_id || !stores.scenarioTypes.has(b.scenario_type_id)) {
        return `unknown scenario_type_id '${b.scenario_type_id ?? ''}' — GET /api/v1/sim/scenario-types lists the six shipped types`;
      }
      if (!b.name || !b.name.trim()) return 'name is required';
    }
    if (b.assumption_ids) {
      const missing = b.assumption_ids.filter((id) => !stores.assumptions.has(id));
      if (missing.length) return `unknown assumption ids: ${missing.join(', ')}`;
    }
    if (b.horizon_hours !== undefined && (b.horizon_hours < 1 || b.horizon_hours > 4320)) return 'horizon_hours must be 1–4320';
    return null;
  }

  app.get('/api/v1/sim/scenarios', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: stores.scenarios.size,
    items: [...stores.scenarios.values()].sort((a, b) => (a.created_at < b.created_at ? -1 : 1)),
  }));

  app.get<{ Params: { id: string } }>('/api/v1/sim/scenarios/:id', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const s = stores.scenarios.get(req.params.id);
    if (!s) return notFound(reply, `scenario ${req.params.id}`);
    return s;
  });

  app.post<{ Body: ScenarioBody }>('/api/v1/sim/scenarios', { preHandler: requirePermission(ctx, 'scenarios.write') }, async (req, reply) => {
    const b = req.body ?? {};
    const err = validateScenarioBody(b, true);
    if (err) return badRequest(reply, err);
    const actor = actorOf(req, ctx);
    // DTO whitelist (OWASP API-3): only these fields reach the store.
    const s: Scenario = {
      scenario_id: `scn-${ulid().slice(-8).toLowerCase()}`,
      scenario_type_id: b.scenario_type_id!,
      name: b.name!.trim(),
      description: b.description ?? '',
      base_snapshot_ref: 'snapshot://sagarpur-port/seed',
      parameters: b.parameters ?? {},
      spatial_inputs: b.spatial_inputs,
      assumption_ids: b.assumption_ids ?? [],
      seed: Number.isFinite(b.seed) ? Math.floor(b.seed!) : 4000 + stores.scenarios.size,
      horizon_hours: b.horizon_hours ?? 168,
      tags: (b.tags ?? []).map(String),
      created_at: NOW(),
      updated_at: NOW(),
      ...scope,
    };
    stores.scenarios.set(s.scenario_id, s);
    reindexAssumptionLinks();
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scenario.create', object_type: 'scenario', object_id: s.scenario_id, ip: actor.ip });
    ctx.bus.publish(simTopic, 'scenario.created', { scenario_id: s.scenario_id });
    return reply.code(201).send(s);
  });

  app.put<{ Params: { id: string }; Body: ScenarioBody }>('/api/v1/sim/scenarios/:id', { preHandler: requirePermission(ctx, 'scenarios.write') }, async (req, reply) => {
    const s = stores.scenarios.get(req.params.id);
    if (!s) return notFound(reply, `scenario ${req.params.id}`);
    const b = req.body ?? {};
    const err = validateScenarioBody(b, false);
    if (err) return badRequest(reply, err);
    const actor = actorOf(req, ctx);
    if (b.name !== undefined) s.name = String(b.name).trim() || s.name;
    if (b.description !== undefined) s.description = String(b.description);
    if (b.parameters !== undefined) s.parameters = b.parameters;
    if (b.spatial_inputs !== undefined) s.spatial_inputs = b.spatial_inputs;
    if (b.assumption_ids !== undefined) s.assumption_ids = b.assumption_ids;
    if (b.seed !== undefined && Number.isFinite(b.seed)) s.seed = Math.floor(b.seed);
    if (b.horizon_hours !== undefined) s.horizon_hours = b.horizon_hours;
    if (b.tags !== undefined) s.tags = b.tags.map(String);
    s.updated_at = NOW();
    reindexAssumptionLinks();
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scenario.update', object_type: 'scenario', object_id: s.scenario_id, ip: actor.ip });
    return s;
  });

  app.post<{ Params: { id: string } }>('/api/v1/sim/scenarios/:id/clone', { preHandler: requirePermission(ctx, 'scenarios.write') }, async (req, reply) => {
    const src = stores.scenarios.get(req.params.id);
    if (!src) return notFound(reply, `scenario ${req.params.id}`);
    const actor = actorOf(req, ctx);
    const copy: Scenario = {
      ...src,
      parameters: { ...src.parameters },
      assumption_ids: [...src.assumption_ids],
      tags: [...src.tags, 'clone'],
      scenario_id: `scn-${ulid().slice(-8).toLowerCase()}`,
      name: `${src.name} (copy)`,
      seed: src.seed + 1,
      created_at: NOW(),
      updated_at: NOW(),
    };
    stores.scenarios.set(copy.scenario_id, copy);
    reindexAssumptionLinks();
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scenario.clone', object_type: 'scenario', object_id: copy.scenario_id, before_ref: src.scenario_id, ip: actor.ip });
    return reply.code(201).send(copy);
  });

  app.delete<{ Params: { id: string } }>('/api/v1/sim/scenarios/:id', { preHandler: requirePermission(ctx, 'scenarios.write') }, async (req, reply) => {
    const s = stores.scenarios.get(req.params.id);
    if (!s) return notFound(reply, `scenario ${req.params.id}`);
    const actor = actorOf(req, ctx);
    stores.scenarios.delete(s.scenario_id);
    reindexAssumptionLinks();
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scenario.delete', object_type: 'scenario', object_id: s.scenario_id, ip: actor.ip });
    return reply.code(204).send();
  });

  // ---------- Assumptions register (FR-SIM-040) ----------
  const STATUS_FLOW: Record<Assumption['status'], Assumption['status'][]> = {
    draft: ['reviewed'],
    reviewed: ['approved', 'draft'],
    approved: ['retired'],
    retired: [],
  };

  app.get('/api/v1/sim/assumptions', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: stores.assumptions.size,
    items: [...stores.assumptions.values()].sort((a, b) => a.assumption_id.localeCompare(b.assumption_id)),
  }));

  interface AssumptionBody { statement?: string; rationale?: string; source_ref?: string; owner?: string }

  app.post<{ Body: AssumptionBody }>('/api/v1/sim/assumptions', { preHandler: requirePermission(ctx, 'assumptions.write') }, async (req, reply) => {
    const b = req.body ?? {};
    if (!b.statement || !b.statement.trim()) return badRequest(reply, 'statement is required');
    const actor = actorOf(req, ctx);
    const nextNo = Math.max(0, ...[...stores.assumptions.keys()].map((k) => parseInt(k.slice(2), 10) || 0)) + 1;
    const a: Assumption = {
      assumption_id: `A-${String(nextNo).padStart(3, '0')}`,
      statement: b.statement.trim(),
      rationale: b.rationale ?? '',
      source_ref: b.source_ref ?? '',
      owner: b.owner ?? actor.user,
      status: 'draft',
      linked_scenarios: [],
      linked_kpis: [],
      created_at: NOW(),
      updated_at: NOW(),
      ...scope,
    };
    stores.assumptions.set(a.assumption_id, a);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'assumption.create', object_type: 'assumption', object_id: a.assumption_id, ip: actor.ip });
    return reply.code(201).send(a);
  });

  app.patch<{ Params: { id: string }; Body: AssumptionBody }>('/api/v1/sim/assumptions/:id', { preHandler: requirePermission(ctx, 'assumptions.write') }, async (req, reply) => {
    const a = stores.assumptions.get(req.params.id);
    if (!a) return notFound(reply, `assumption ${req.params.id}`);
    const actor = actorOf(req, ctx);
    const b = req.body ?? {};
    if (b.statement !== undefined) a.statement = String(b.statement);
    if (b.rationale !== undefined) a.rationale = String(b.rationale);
    if (b.source_ref !== undefined) a.source_ref = String(b.source_ref);
    if (b.owner !== undefined) a.owner = String(b.owner);
    a.updated_at = NOW();
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'assumption.update', object_type: 'assumption', object_id: a.assumption_id, ip: actor.ip });
    return a;
  });

  app.post<{ Params: { id: string }; Body: { status?: Assumption['status'] } }>(
    '/api/v1/sim/assumptions/:id/status',
    { preHandler: requirePermission(ctx, 'assumptions.write') },
    async (req, reply) => {
      const a = stores.assumptions.get(req.params.id);
      if (!a) return notFound(reply, `assumption ${req.params.id}`);
      const target = req.body?.status;
      if (!target || !STATUS_FLOW[a.status].includes(target)) {
        return badRequest(reply, `illegal status transition ${a.status} -> ${target ?? '?'} (allowed: ${STATUS_FLOW[a.status].join(', ') || 'none'})`);
      }
      const actor = actorOf(req, ctx);
      const before = a.status;
      a.status = target;
      a.updated_at = NOW();
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: `assumption.status:${target}`, object_type: 'assumption', object_id: a.assumption_id, before_ref: before, ip: actor.ip });
      return a;
    },
  );

  // ---------- Runs (FR-SIM-010 / FR-SIM-020) ----------
  function pushProgress(run: SimRunEx): void {
    ctx.push('sim-progress', { run_id: run.run_id, progress_pct: run.progress_pct, state: run.state, engine: run.engine });
  }

  function finalizeStats(
    run: SimRunEx, scenario: Scenario, type: ScenarioType, samples: Map<string, number[]>,
  ): void {
    const n = run.replications;
    const t = tQuantile(n);
    const kpis: SimRun['kpis'] = {};
    for (const def of type.kpis) {
      const xs = samples.get(def.key) ?? [];
      if (!xs.length) continue;
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
      const sd = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)) : 0;
      const half = (t * sd) / Math.sqrt(xs.length);
      kpis[def.key] = {
        mean: +mean.toFixed(3),
        ci95: [+(mean - half).toFixed(3), +(mean + half).toFixed(3)],
        unit: def.unit,
        derivation: {
          inputs: ['world.calls (seeded schedule)', 'world.entities (berths/cranes/gates/corridor)', ...Object.keys(scenario.parameters).map((k) => `parameters.${k}`)],
          method: `${run.engine} discrete-event model '${type.scenario_type_id}', n=${xs.length} replications, mean ± t(${xs.length - 1})·s/√n (t=${t}); simulated results under stated assumptions`,
          assumption_ids: scenario.assumption_ids,
        },
      };
    }
    run.kpis = kpis;
  }

  async function executeTs(run: SimRunEx, scenario: Scenario, type: ScenarioType): Promise<void> {
    const samples = new Map<string, number[]>();
    for (let i = 0; i < run.replications; i++) {
      const result = runModel(type.scenario_type_id, {
        world,
        parameters: scenario.parameters,
        seed: scenario.seed,
        replication: i,
        horizonH: scenario.horizon_hours,
      });
      for (const [k, v] of Object.entries(result.kpis)) {
        if (!samples.has(k)) samples.set(k, []);
        samples.get(k)!.push(v);
      }
      if (i === 0) timelines.set(run.run_id, result.timeline);
      run.progress_pct = Math.round(((i + 1) / run.replications) * 100);
      pushProgress(run);
      await new Promise((r) => setImmediate(r)); // keep the event loop breathing
    }
    finalizeStats(run, scenario, type, samples);
  }

  async function executeSimpy(run: SimRunEx, scenario: Scenario, type: ScenarioType): Promise<void> {
    const simStart = simWindowStartMs();
    const calls = world.calls
      .filter((c) => c.etb >= simStart && c.etb < simStart + scenario.horizon_hours * 3600_000)
      .map((c) => {
        const v = world.entities.find((e) => e.entity_id === c.vessel_id);
        return {
          etb: (c.etb - simStart) / 3600_000,
          etd: (c.etd - simStart) / 3600_000,
          arr: Math.max(0, (c.eta - simStart) / 3600_000),
          berth_id: c.berth_id,
          loa: Number(v?.properties.loa_m ?? 220),
          draft: Number(v?.properties.draft_m ?? 11),
          kind: String(v?.properties.vessel_type ?? 'container'),
          moves: c.moves_planned,
          vessel: v?.display_name ?? c.vessel_id,
        };
      });
    const berths = world.entities
      .filter((e) => e.entity_id.startsWith('twn-berth-'))
      .map((e) => ({
        berth_id: e.entity_id,
        length_m: Number(e.properties.length_m ?? 300),
        draft_m: Number(e.properties.design_draft_m ?? 12),
        kind: String(e.properties.cargo_kind ?? 'container'),
      }));
    run.progress_pct = 15;
    pushProgress(run);
    const res = await fetch(`${PY_BASE}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scenario_type_id: type.scenario_type_id,
        parameters: scenario.parameters,
        seed: scenario.seed,
        replications: run.replications,
        horizon_hours: scenario.horizon_hours,
        sim_start_ms: simStart,
        calls,
        berths,
      }),
    });
    if (!res.ok) throw new Error(`sim-svc responded ${res.status}`);
    const body = (await res.json()) as {
      samples: Record<string, number[]>;
      timeline: TimelineEvent[];
    };
    run.progress_pct = 90;
    pushProgress(run);
    const samples = new Map(Object.entries(body.samples));
    timelines.set(run.run_id, body.timeline ?? []);
    finalizeStats(run, scenario, type, samples);
  }

  async function executeRun(run: SimRunEx, scenario: Scenario, type: ScenarioType): Promise<void> {
    run.state = 'running';
    run.started_at = NOW();
    pushProgress(run);
    try {
      if (PY_TYPES.has(type.scenario_type_id) && (await simpyReachable())) {
        try {
          run.engine = 'simpy';
          await executeSimpy(run, scenario, type);
        } catch {
          // Python engine failed mid-flight — honest fallback, never fail the run.
          run.engine = 'ts-des';
          await executeTs(run, scenario, type);
        }
      } else {
        run.engine = 'ts-des';
        await executeTs(run, scenario, type);
      }
      run.state = 'completed';
      run.progress_pct = 100;
      run.finished_at = NOW();
      run.timeline_ref = `sim://runs/${run.run_id}/timeline`;
      ctx.bus.publish(simTopic, 'sim.run.completed', { run_id: run.run_id, scenario_id: scenario.scenario_id, engine: run.engine });
    } catch (e) {
      run.state = 'failed';
      run.error = e instanceof Error ? e.message : String(e);
      run.finished_at = NOW();
      ctx.bus.publish(simTopic, 'sim.run.failed', { run_id: run.run_id, error: run.error });
    }
    pushProgress(run);
  }

  app.post<{ Body: { scenario_id?: string; replications?: number } }>(
    '/api/v1/sim/runs',
    { preHandler: requirePermission(ctx, 'scenarios.write') },
    async (req, reply) => {
      const scenarioId = req.body?.scenario_id;
      const scenario = scenarioId ? stores.scenarios.get(scenarioId) : undefined;
      if (!scenario) return notFound(reply, `scenario ${scenarioId ?? '?'}`);
      const type = stores.scenarioTypes.get(scenario.scenario_type_id);
      if (!type) return badRequest(reply, `scenario references unknown type '${scenario.scenario_type_id}'`);
      const replications = Math.min(25, Math.max(1, Math.round(req.body?.replications ?? 10)));
      const actor = actorOf(req, ctx);
      const run: SimRunEx = {
        run_id: `run-${ulid().slice(-10).toLowerCase()}`,
        scenario_id: scenario.scenario_id,
        state: 'queued',
        progress_pct: 0,
        seeds: Array.from({ length: replications }, (_, i) => scenario.seed + i),
        data_mode: 'SIMULATED',
        assumption_ids: [...scenario.assumption_ids],
        engine: 'ts-des',
        replications,
        ...scope,
      };
      stores.runs.set(run.run_id, run);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'sim.run.start', object_type: 'sim-run', object_id: run.run_id, after_ref: scenario.scenario_id, ip: actor.ip });
      ctx.bus.publish(simTopic, 'sim.run.queued', { run_id: run.run_id, scenario_id: scenario.scenario_id });
      pushProgress(run);
      setImmediate(() => void executeRun(run, scenario, type));
      return reply.code(202).send(present(run));
    },
  );

  function present(run: SimRun): Record<string, unknown> {
    const scenario = stores.scenarios.get(run.scenario_id);
    return {
      ...run,
      scenario_name: scenario?.name ?? run.scenario_id,
      scenario_type_id: scenario?.scenario_type_id,
      source_id: 'sim://run-engine',
      ingested_at: run.finished_at ?? run.started_at ?? NOW(),
    };
  }

  app.get('/api/v1/sim/runs', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: stores.runs.size,
    items: [...stores.runs.values()]
      .sort((a, b) => ((a.started_at ?? '') < (b.started_at ?? '') ? 1 : -1))
      .map(present),
    data_mode: 'SIMULATED',
    source_id: 'sim://run-engine',
    ingested_at: NOW(),
  }));

  app.get<{ Params: { id: string } }>('/api/v1/sim/runs/:id', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const run = stores.runs.get(req.params.id);
    if (!run) return notFound(reply, `run ${req.params.id}`);
    return { ...present(run), timeline: timelines.get(run.run_id) ?? [] };
  });

  // FR-SIM-020 — side-by-side comparison with per-KPI direction-aware verdicts.
  app.get<{ Querystring: { a?: string; b?: string } }>('/api/v1/sim/compare', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const runA = req.query.a ? stores.runs.get(req.query.a) : undefined;
    const runB = req.query.b ? stores.runs.get(req.query.b) : undefined;
    if (!runA || !runB) return notFound(reply, 'one or both runs');
    if (runA.state !== 'completed' || runB.state !== 'completed') {
      return badRequest(reply, 'both runs must be completed before comparing');
    }
    const scnA = stores.scenarios.get(runA.scenario_id);
    const scnB = stores.scenarios.get(runB.scenario_id);
    const typeA = scnA ? stores.scenarioTypes.get(scnA.scenario_type_id) : undefined;
    const kpis: Record<string, unknown> = {};
    for (const [key, a] of Object.entries(runA.kpis ?? {})) {
      const b = runB.kpis?.[key];
      if (!b) continue;
      const def = typeA?.kpis.find((k) => k.key === key);
      const direction = def?.direction ?? 'lower_better';
      const delta = +(b.mean - a.mean).toFixed(3);
      const better =
        delta === 0 ? 'tie' : direction === 'lower_better' ? (delta < 0 ? 'b' : 'a') : delta > 0 ? 'b' : 'a';
      kpis[key] = {
        label: def?.label ?? key,
        unit: a.unit,
        direction,
        a: { mean: a.mean, ci95: a.ci95 },
        b: { mean: b.mean, ci95: b.ci95 },
        delta,
        delta_pct: a.mean !== 0 ? +((delta / Math.abs(a.mean)) * 100).toFixed(1) : null,
        better,
      };
    }
    return {
      a: present(runA),
      b: present(runB),
      kpis,
      assumption_ids: [...new Set([...runA.assumption_ids, ...runB.assumption_ids])].sort(),
      timeline_a: timelines.get(runA.run_id) ?? [],
      timeline_b: timelines.get(runB.run_id) ?? [],
      data_mode: 'SIMULATED',
      source_id: 'sim://run-engine',
      ingested_at: NOW(),
      statement: 'Simulated results under stated assumptions — no baseline-improvement claim is made.',
    };
  });

  // Engine status surface for the studio (engine badge + parity note).
  app.get('/api/v1/sim/engine', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    ts_des: 'available',
    simpy: (await simpyReachable()) ? 'available' : 'unreachable',
    simpy_url: PY_BASE,
    dispatch_types: [...PY_TYPES],
    note: 'Runs dispatch to the SimPy sim-svc when reachable; otherwise the in-process ts-des models execute. A run never fails because the Python engine is down.',
  }));
}
