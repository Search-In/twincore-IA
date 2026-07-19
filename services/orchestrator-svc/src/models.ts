/**
 * TS discrete-event simulation models — Port Pack scenario types (§10.1–10.2).
 * D1-2 core. FR-SIM-002 (berth/crane/yard-gate/corridor/monsoon), FR-SIM-003
 * (asset lifecycle), FR-SIM-010 (deterministic given seed; every replication is
 * a pure function of (world, parameters, scenario.seed, replication index)).
 * These are honest small DES/queueing models: every KPI carries a derivation
 * and assumption ids; nothing here claims baseline improvement.
 */

import {
  Rng, SEED_EPOCH_MS, gateDemandPerHour, tideLevel, windSpeed,
  type World,
} from '@twincore/shared';

const H = 3600_000;

export interface TimelineEvent {
  t_h: number;
  event: string;
}

export interface ModelInput {
  world: World;
  parameters: Record<string, unknown>;
  seed: number;
  replication: number;
  horizonH: number;
}

export interface ModelResult {
  kpis: Record<string, number>;
  timeline: TimelineEvent[];
}

/** Stable simulation window anchor: 30 days into the seeded schedule (plenty of traffic). */
export function simWindowStartMs(): number {
  return SEED_EPOCH_MS + 30 * 24 * H;
}

/**
 * Background (non-port) urban traffic on the access corridor as a fraction of
 * segment capacity — twin rush peaks 09:30/19:00 IST. Documented model input:
 * without it the BPR curve never leaves free flow at port-only volumes.
 */
function corridorBackgroundFrac(simStartMs: number, h: number): number {
  const istH = (simStartMs / H + h + 5.5) % 24;
  const rush = Math.exp(-((istH - 9.5) ** 2) / 5) + Math.exp(-((istH - 19) ** 2) / 5);
  return 0.42 + 0.38 * Math.min(1, rush);
}

const num = (p: Record<string, unknown>, k: string, d: number): number =>
  typeof p[k] === 'number' && Number.isFinite(p[k] as number) ? (p[k] as number) : d;
const bool = (p: Record<string, unknown>, k: string, d: boolean): boolean =>
  typeof p[k] === 'boolean' ? (p[k] as boolean) : d;
const str = (p: Record<string, unknown>, k: string, d: string): string =>
  typeof p[k] === 'string' ? (p[k] as string) : d;
const arr = (p: Record<string, unknown>, k: string): string[] =>
  Array.isArray(p[k]) ? (p[k] as unknown[]).map(String) : [];

export function runModel(scenarioTypeId: string, input: ModelInput): ModelResult {
  switch (scenarioTypeId) {
    case 'port.berth_allocation': return berthAllocation(input);
    case 'port.quay_crane_allocation': return quayCraneAllocation(input);
    case 'port.yard_gate_flow': return yardGateFlow(input);
    case 'port.corridor_decongestion': return corridorDecongestion(input);
    case 'port.monsoon_disruption': return monsoonDisruption(input);
    case 'port.asset_lifecycle': return assetLifecycle(input);
    default:
      throw new Error(`No ts-des model for scenario type '${scenarioTypeId}'`);
  }
}

// ---------------------------------------------------------------------------
// 1. Berth allocation & vessel queue (event-driven DES)
// ---------------------------------------------------------------------------

interface Ship {
  name: string;
  arrH: number;
  loa: number;
  draft: number;
  kind: string; // container | bulk | tanker
  serviceH: number;
}

interface BerthState {
  id: string;
  code: string;
  lengthM: number;
  draftM: number;
  kind: string; // container | bulk | liquid
  freeAtH: number;
}

function kindCompatible(vesselKind: string, berthKind: string): boolean {
  if (vesselKind === 'container') return berthKind === 'container';
  if (vesselKind === 'bulk') return berthKind === 'bulk';
  if (vesselKind === 'tanker') return berthKind === 'liquid';
  return false;
}

function berthAllocation(input: ModelInput): ModelResult {
  const { world, parameters: p, horizonH } = input;
  const rng = new Rng(`${input.seed}:berth:${input.replication}`);
  const timeline: TimelineEvent[] = [];
  const log = (tH: number, event: string): void => {
    if (input.replication === 0 && timeline.length < 60) timeline.push({ t_h: +tH.toFixed(2), event });
  };

  const arrivalMode = str(p, 'arrival_mode', 'schedule');
  const factor = num(p, 'service_time_factor', 1.0);
  const tideEnforced = bool(p, 'tide_window_enforced', true);
  const closed = new Set(arr(p, 'berths_closed'));
  const simStart = simWindowStartMs();

  const berths: BerthState[] = world.entities
    .filter((e) => e.entity_id.startsWith('twn-berth-') && !closed.has(e.entity_id))
    .map((e) => ({
      id: e.entity_id,
      code: String(e.properties.berth_no ?? e.entity_id),
      lengthM: Number(e.properties.length_m ?? 300),
      draftM: Number(e.properties.design_draft_m ?? 12),
      kind: String(e.properties.cargo_kind ?? 'container'),
      freeAtH: 0,
    }));
  if (closed.size) log(0, `Berths closed for scenario: ${[...closed].map((b) => b.slice(-2).toUpperCase()).join(', ')}`);

  const vesselOf = (id: string) => world.entities.find((e) => e.entity_id === id);

  // Occupancy carried in from calls already alongside at window start.
  for (const c of world.calls) {
    if (c.etb < simStart && c.etd > simStart) {
      const b = berths.find((bb) => bb.id === c.berth_id);
      if (b) b.freeAtH = Math.min(horizonH, ((c.etd - simStart) / H) * factor);
    }
  }
  let occupiedH = berths.reduce((s, b) => s + b.freeAtH, 0);

  // Arrivals.
  const ships: Ship[] = [];
  if (arrivalMode === 'schedule') {
    for (const c of world.calls) {
      if (c.etb >= simStart && c.etb < simStart + horizonH * H) {
        const v = vesselOf(c.vessel_id);
        ships.push({
          name: v?.display_name ?? c.vessel_id,
          arrH: Math.max(0, (c.eta - simStart) / H),
          loa: Number(v?.properties.loa_m ?? 220),
          draft: Number(v?.properties.draft_m ?? 11),
          kind: String(v?.properties.vessel_type ?? 'container'),
          serviceH: ((c.etd - c.etb) / H) * factor * rng.range(0.9, 1.1),
        });
      }
    }
  } else {
    const ratePerH = num(p, 'arrival_rate_per_day', 6) / 24;
    let t = rng.exp(ratePerH);
    while (t < horizonH) {
      const kind = rng.next() < 0.6 ? 'container' : rng.next() < 0.62 ? 'bulk' : 'tanker';
      const base = kind === 'container' ? rng.range(16, 34) : rng.range(30, 54);
      ships.push({
        name: `Arrival ${ships.length + 1} (${kind})`,
        arrH: t,
        loa: kind === 'container' ? rng.range(180, 335) : rng.range(140, 240),
        draft: rng.range(9, 14),
        kind,
        serviceH: base * factor * rng.range(0.9, 1.1),
      });
      t += rng.exp(ratePerH);
    }
  }
  ships.sort((a, b) => a.arrH - b.arrH);

  const tideOkAt = (tH: number): boolean => tideLevel(world, 'twn-tide-t1', simStart + tH * H) > 3.2;
  const nextTideOk = (tH: number): number => {
    let t = tH;
    for (let i = 0; i < 13 * 4 && !tideOkAt(t); i++) t += 0.25;
    return t;
  };

  // Event loop: arrivals + berth releases + tide rechecks.
  const queue: Ship[] = [];
  const waits: number[] = [];
  let maxQueue = 0;
  let served = 0;
  let shipIdx = 0;
  const events: number[] = ships.map((s) => s.arrH);
  const compat = (s: Ship, b: BerthState): boolean =>
    kindCompatible(s.kind, b.kind) && b.lengthM >= s.loa && b.draftM >= s.draft;

  const tryAssign = (tH: number): void => {
    let assigned = true;
    while (assigned && queue.length) {
      assigned = false;
      for (let qi = 0; qi < queue.length; qi++) {
        const s = queue[qi];
        const b = berths.find((bb) => bb.freeAtH <= tH && compat(s, bb));
        if (!b) continue;
        if (tideEnforced && !tideOkAt(tH)) {
          const tOk = nextTideOk(tH);
          log(tH, `${s.name} holds for tide window (level <= 3.2 m); next entry ${tOk.toFixed(1)} h`);
          events.push(tOk);
          return; // entrance gate blocks everyone until tide serves
        }
        queue.splice(qi, 1);
        const wait = tH - s.arrH;
        waits.push(wait);
        served++;
        b.freeAtH = tH + s.serviceH;
        occupiedH += Math.max(0, Math.min(horizonH, b.freeAtH) - tH);
        events.push(b.freeAtH);
        log(tH, `${s.name} berths at ${b.code} — waited ${wait.toFixed(1)} h, service ${s.serviceH.toFixed(1)} h`);
        assigned = true;
        break;
      }
    }
  };

  while (events.length) {
    events.sort((a, b) => a - b);
    const tH = events.shift()!;
    if (tH > horizonH) break;
    while (shipIdx < ships.length && ships[shipIdx].arrH <= tH) {
      const s = ships[shipIdx++];
      queue.push(s);
      log(s.arrH, `${s.name} arrives (LOA ${s.loa.toFixed(0)} m, draft ${s.draft.toFixed(1)} m)`);
    }
    tryAssign(tH);
    maxQueue = Math.max(maxQueue, queue.length);
  }
  // Ships still waiting at horizon end accrue wait to the horizon (documented in method).
  for (const s of queue) waits.push(Math.max(0, horizonH - s.arrH));

  const avgWait = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;
  const occupancy = berths.length ? (100 * occupiedH) / (berths.length * horizonH) : 0;
  log(horizonH, `Horizon end — ${served} vessels served, ${queue.length} still queued`);

  return {
    kpis: {
      avg_wait_h: +avgWait.toFixed(2),
      berth_occupancy_pct: +Math.min(100, occupancy).toFixed(1),
      max_queue: maxQueue,
    },
    timeline,
  };
}

// ---------------------------------------------------------------------------
// 2. Quay crane allocation
// ---------------------------------------------------------------------------

function quayCraneAllocation(input: ModelInput): ModelResult {
  const { world, parameters: p, horizonH } = input;
  const rng = new Rng(`${input.seed}:qc:${input.replication}`);
  const timeline: TimelineEvent[] = [];
  const simStart = simWindowStartMs();
  const cranes = num(p, 'cranes_per_vessel', 2);
  const rate = num(p, 'moves_per_hour', 26);
  const interference = num(p, 'interference_factor', 0.9);
  const fleet = world.entities.filter((e) => e.entity_id.startsWith('twn-qc-')).length || 8;

  const calls = world.calls.filter(
    (c) => c.moves_planned > 0 && c.etb < simStart + horizonH * H && c.etd > simStart,
  );
  const services: number[] = [];
  let craneBusyH = 0;
  for (const c of calls) {
    const effRate = cranes * rate * Math.pow(interference, cranes - 1);
    const serviceH = (c.moves_planned / effRate) * rng.range(0.9, 1.1);
    services.push(serviceH);
    const startH = Math.max(0, (c.etb - simStart) / H);
    craneBusyH += Math.min(serviceH, Math.max(0, horizonH - startH)) * cranes;
    if (input.replication === 0 && timeline.length < 40) {
      timeline.push({
        t_h: +startH.toFixed(2),
        event: `${c.call_ref}: ${c.moves_planned.toLocaleString('en-IN')} moves / ${cranes} cranes @ ${rate}/h (interference ${interference}) -> ${serviceH.toFixed(1)} h alongside`,
      });
    }
  }
  const avgService = services.length ? services.reduce((a, b) => a + b, 0) / services.length : 0;
  const utilization = (100 * craneBusyH) / (fleet * horizonH);

  return {
    kpis: {
      avg_service_h: +avgService.toFixed(2),
      crane_utilization_pct: +Math.min(100, utilization).toFixed(1),
    },
    timeline,
  };
}

// ---------------------------------------------------------------------------
// 3. Yard & gate flow (hourly M/M/c approximation + explicit backlog)
// ---------------------------------------------------------------------------

function erlangCWaitH(lambda: number, mu: number, c: number): number {
  const a = lambda / mu;
  if (a >= c * 0.999) return 4; // saturation handled by explicit backlog
  let sum = 1;
  let term = 1;
  for (let k = 1; k < c; k++) {
    term *= a / k;
    sum += term;
  }
  const pc = (term * (a / c)) / (1 - a / c);
  const p0 = 1 / (sum + pc);
  return (pc * p0) / (c * mu - lambda);
}

function yardGateFlow(input: ModelInput): ModelResult {
  const { world, parameters: p, horizonH } = input;
  const rng = new Rng(`${input.seed}:gate:${input.replication}`);
  const timeline: TimelineEvent[] = [];
  const simStart = simWindowStartMs();
  const lanes = Math.max(1, Math.round(num(p, 'lanes_open', 4)));
  const factor = num(p, 'arrival_factor', 1.0);
  const strategy = str(p, 'yard_strategy', 'balanced');
  const yardCycleMin = strategy === 'nearest-block' ? 26 : strategy === 'segregated' ? 31 : 28;
  const MU = 52; // txns/h/lane (A-005)
  const cap = lanes * MU;

  let backlog = 0;
  let turnSum = 0;
  let turnWeight = 0;
  const queueLens: number[] = [];
  let peakLogged = false;
  for (let h = 0; h < horizonH; h++) {
    const tMs = simStart + h * H;
    const arrivals = gateDemandPerHour(world, tMs) * factor * (1 + (rng.next() - 0.5) * 0.12);
    const offered = arrivals + backlog;
    backlog = Math.max(0, offered - cap);
    const erlangWq = erlangCWaitH(Math.min(arrivals, cap * 0.999), MU, lanes);
    const waitMin = (erlangWq + backlog / cap) * 60;
    const queueLen = backlog + Math.min(arrivals, cap * 0.999) * erlangWq;
    queueLens.push(queueLen);
    turnSum += (waitMin + yardCycleMin) * arrivals;
    turnWeight += arrivals;
    if (input.replication === 0 && backlog > cap * 0.4 && !peakLogged && timeline.length < 40) {
      timeline.push({ t_h: h, event: `Gate saturated: demand ${arrivals.toFixed(0)}/h vs capacity ${cap}/h — backlog ${backlog.toFixed(0)} trucks` });
      peakLogged = true;
    }
    if (backlog === 0) peakLogged = false;
  }
  const sorted = [...queueLens].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  if (input.replication === 0) {
    timeline.push({ t_h: horizonH, event: `Horizon end — ${lanes} lanes @ ${MU}/h, yard strategy '${strategy}' (${yardCycleMin} min cycle)` });
  }

  return {
    kpis: {
      avg_turn_min: +(turnWeight ? turnSum / turnWeight : 0).toFixed(1),
      p95_gate_queue: +p95.toFixed(0),
    },
    timeline,
  };
}

// ---------------------------------------------------------------------------
// 4. Corridor decongestion (hourly BPR link model, incident injection)
// ---------------------------------------------------------------------------

function corridorDecongestion(input: ModelInput): ModelResult {
  const { world, parameters: p, horizonH } = input;
  const rng = new Rng(`${input.seed}:corr:${input.replication}`);
  const timeline: TimelineEvent[] = [];
  const simStart = simWindowStartMs();
  const incidentSeg = Math.round(num(p, 'incident_segment', 0));
  const incidentH = num(p, 'incident_duration_min', 60) / 60;
  const adaptive = str(p, 'signal_policy', 'fixed') === 'adaptive';
  const freightLane = bool(p, 'freight_priority_lane', false);
  const INCIDENT_START = 6;
  const CAP_PER_LANE = 900; // veh/h/lane

  const segs = world.entities
    .filter((e) => e.entity_id.startsWith('twn-corridor-'))
    .map((e) => ({
      id: e.entity_id,
      no: Number(e.properties.segment_no ?? 1),
      lanes: Number(e.properties.lanes ?? 4),
      lengthKm: Number(e.properties.length_km ?? 1.5),
    }))
    .sort((a, b) => a.no - b.no);

  let travelSum = 0;
  let worstLos = 1;
  if (incidentSeg > 0 && input.replication === 0) {
    timeline.push({ t_h: INCIDENT_START, event: `Incident on segment S${String(incidentSeg).padStart(2, '0')} — 2 lanes closed for ${(incidentH * 60).toFixed(0)} min` });
  }
  for (let h = 0; h < horizonH; h++) {
    const tMs = simStart + h * H;
    let travelH = 0;
    for (const s of segs) {
      const ff = s.no <= 4 ? 62 : 74;
      let lanes = s.lanes;
      if (incidentSeg === s.no && h >= INCIDENT_START && h < INCIDENT_START + incidentH) lanes = Math.max(1, lanes - 2);
      let capacity = lanes * CAP_PER_LANE;
      if (adaptive && s.no <= 4) capacity *= 1.08;
      if (freightLane && s.no <= 4) capacity *= 0.94; // one lane reserved: general capacity drops
      // demand: port coupling (A-006) + background urban traffic on the corridor
      const decay = 1 - (s.no - 1) * 0.05;
      let portFlow = gateDemandPerHour(world, tMs) * 3.2 * decay * (1 + (rng.next() - 0.5) * 0.08);
      if (freightLane && s.no <= 4) portFlow *= 0.9; // freight moved to its own lane
      const bg = corridorBackgroundFrac(simStart, h) * s.lanes * CAP_PER_LANE * (s.no <= 4 ? 1 : 0.85);
      const flow = portFlow + bg;
      const vc = flow / capacity;
      const t0 = s.lengthKm / ff;
      travelH += t0 * (1 + 0.15 * Math.pow(vc, 4));
      const los = vc <= 0.35 ? 1 : vc <= 0.55 ? 2 : vc <= 0.75 ? 3 : vc <= 0.9 ? 4 : vc <= 1.0 ? 5 : 6;
      if (los > worstLos) {
        worstLos = los;
        if (input.replication === 0 && timeline.length < 40) {
          timeline.push({ t_h: h, event: `LOS ${String.fromCharCode(64 + los)} reached on S${String(s.no).padStart(2, '0')} (v/c ${vc.toFixed(2)})` });
        }
      }
    }
    travelSum += travelH * 60;
  }

  return {
    kpis: {
      avg_travel_min: +(travelSum / horizonH).toFixed(1),
      worst_los: worstLos,
    },
    timeline,
  };
}

// ---------------------------------------------------------------------------
// 5. Monsoon disruption chain — the cross-domain showpiece (D1-2)
// ---------------------------------------------------------------------------

function monsoonDisruption(input: ModelInput): ModelResult {
  const { world, parameters: p, horizonH } = input;
  const rng = new Rng(`${input.seed}:monsoon:${input.replication}`);
  const timeline: TimelineEvent[] = [];
  const log = (tH: number, event: string): void => {
    if (input.replication === 0 && timeline.length < 60) timeline.push({ t_h: +tH.toFixed(2), event });
  };
  const simStart = simWindowStartMs();
  const squallStart = 6;
  const squallDur = num(p, 'squall_duration_h', 4);
  const windLimit = num(p, 'pilotage_wind_limit_ms', 17);
  const priority = str(p, 'recovery_priority', 'fifo');
  const metering = bool(p, 'gate_metering', false);
  const GATE_CAP = 4 * 52; // A-005
  const TRANSIT_H = 1.7; // inbound pilotage transit — berthings whose transit overlaps the squall are pushed

  interface Queued { call_ref: string; vessel: string; etbH: number; moves: number; kind: 'arrival' | 'departure' }
  const squallEnd = squallStart + squallDur;
  const squallWind = windLimit + rng.range(2.5, 6.5);
  const nameOf = (vesselId: string): string => world.entities.find((e) => e.entity_id === vesselId)?.display_name ?? vesselId;
  log(squallStart, `Squall onset: sustained wind ${squallWind.toFixed(1)} m/s > ${windLimit} m/s limit — pilotage suspended, quay cranes stopped (A-004, A-010)`);

  // Marine plan inside the horizon: berthings (arrivals) and unberthings (departures).
  const plan: Queued[] = [];
  const delayedMoves: { readyH: number; moves: number }[] = [];
  for (const c of world.calls) {
    const etbH = (c.etb - simStart) / H;
    const etdH = (c.etd - simStart) / H;
    if (etbH >= 0 && etbH < horizonH) plan.push({ call_ref: c.call_ref, vessel: nameOf(c.vessel_id), etbH, moves: c.moves_planned, kind: 'arrival' });
    if (etdH >= 0 && etdH < horizonH) plan.push({ call_ref: c.call_ref, vessel: nameOf(c.vessel_id), etbH: etdH, moves: 0, kind: 'departure' });
    // Alongside deficit: cargo ops stop while cranes are wind-bound — those moves shift later.
    const overlap = Math.max(0, Math.min(etdH, squallEnd) - Math.max(etbH, squallStart));
    if (overlap > 0 && c.moves_planned > 0) {
      const ratePerH = c.moves_planned / Math.max(1, etdH - etbH);
      const lostMoves = ratePerH * overlap * rng.range(0.9, 1.1);
      delayedMoves.push({ readyH: squallEnd, moves: lostMoves });
      log(Math.max(0, Math.max(etbH, squallStart)), `${nameOf(c.vessel_id)} alongside: crane ops suspended ${overlap.toFixed(1)} h — ~${Math.round(lostMoves)} moves shift past the squall`);
    }
  }
  plan.sort((a, b) => a.etbH - b.etbH);

  const queue: Queued[] = [];
  let queuePeak = 0;
  let recoveryH = 0;
  let recovered = false;
  let planIdx = 0;
  let tH = 0;
  let movementBudgetH = 0;
  const movementH = (): number => rng.range(0.6, 0.9); // pilot/tug cycle per movement during recovery
  while (tH < horizonH) {
    const suspended =
      (tH >= squallStart && tH < squallEnd) ||
      (windSpeed(world, 'twn-met-m1', simStart + tH * H) > windLimit && tH < squallEnd + 1);
    while (planIdx < plan.length && plan[planIdx].etbH <= tH) {
      const q = plan[planIdx++];
      const transitBlocked = q.kind === 'arrival' && q.etbH - TRANSIT_H < squallEnd && q.etbH >= squallStart - TRANSIT_H;
      if (suspended || transitBlocked || queue.length) {
        queue.push(q);
        if (q.kind === 'arrival') log(tH, `${q.vessel} (${q.call_ref}) joins the waiting queue — ${queue.filter((x) => x.kind === 'arrival').length} vessels held off the berths`);
        else log(tH, `${q.vessel} departure held — berth stays occupied`);
      }
      // otherwise the movement happens on schedule
    }
    queuePeak = Math.max(queuePeak, queue.filter((x) => x.kind === 'arrival').length);
    if (!suspended && queue.length) {
      if (priority === 'largest-first') queue.sort((a, b) => b.moves - a.moves);
      else queue.sort((a, b) => a.etbH - b.etbH); // fifo & schedule-integrity: earliest schedule first
      movementBudgetH += 1;
      let cost = movementH();
      while (movementBudgetH >= cost && queue.length) {
        movementBudgetH -= cost;
        cost = movementH();
        const q = queue.shift()!;
        const delay = tH - q.etbH;
        if (q.kind === 'arrival') {
          delayedMoves.push({ readyH: tH + 2, moves: q.moves }); // moves land after lashing/first lifts
          log(tH, `${q.vessel} berths ${delay.toFixed(1)} h late (${priority} recovery) — ${q.moves.toLocaleString('en-IN')} moves shifted`);
        }
        if (!queue.length && !recovered) {
          recovered = true;
          recoveryH = Math.max(0, tH - squallEnd);
          log(tH, `Movement backlog cleared — recovery took ${recoveryH.toFixed(1)} h after squall end`);
        }
      }
    }
    queuePeak = Math.max(queuePeak, queue.filter((x) => x.kind === 'arrival').length);
    tH += 1;
  }
  if (!recovered && queue.length) recoveryH = horizonH - squallEnd; // did not recover inside horizon

  // Landside coupling: shifted moves → truck surge → gate backlog → corridor delay.
  const TRUCKS_PER_MOVE = 0.7;
  const SPREAD_H = 12;
  const extraAt = (h: number): number => {
    let x = 0;
    for (const d of delayedMoves) {
      if (h >= d.readyH && h < d.readyH + SPREAD_H) x += (d.moves * TRUCKS_PER_MOVE) / SPREAD_H;
    }
    return x;
  };
  let gateBacklog = 0;
  let gateBacklogPeak = 0;
  let meterBuffer = 0;
  let meterHeldPeak = 0;
  let corridorDelayVehH = 0;
  let backlogPeakLogged = false;
  for (let h = 0; h < horizonH; h++) {
    const tMs = simStart + h * H;
    const base = gateDemandPerHour(world, tMs);
    let demand = base + extraAt(h);
    if (metering) {
      // Vehicle-booking smoothing: inflow above ~gate capacity is held upstream
      // (virtual queue at truck parks) instead of stacking at the gate/corridor.
      meterBuffer += Math.max(0, demand - GATE_CAP * 0.98);
      demand = Math.min(demand, GATE_CAP * 0.98);
      const headroom = Math.max(0, GATE_CAP * 0.98 - demand);
      const release = Math.min(meterBuffer, headroom);
      demand += release;
      meterBuffer -= release;
      meterHeldPeak = Math.max(meterHeldPeak, meterBuffer);
    }
    gateBacklog = Math.max(0, gateBacklog + demand - GATE_CAP);
    if (gateBacklog > gateBacklogPeak) gateBacklogPeak = gateBacklog;
    if (input.replication === 0 && gateBacklog > 100 && !backlogPeakLogged) {
      log(h, `Gate backlog ${gateBacklog.toFixed(0)} trucks at the physical gate`);
      backlogPeakLogged = true;
    }
    // corridor: background urban traffic + port surge on the 4 urban segments (BPR)
    const portFlowVeh = (demand + gateBacklog * 0.3) * 3.2;
    for (let segNo = 1; segNo <= 4; segNo++) {
      const capacity = 6 * 900;
      const bg = corridorBackgroundFrac(simStart, h) * capacity;
      const flow = bg + portFlowVeh * (1 - (segNo - 1) * 0.05);
      const vc = flow / capacity;
      const t0 = 1.5 / 62;
      const tCong = t0 * (1 + 0.15 * Math.pow(vc, 4));
      corridorDelayVehH += (tCong - t0) * flow;
    }
  }
  if (metering && meterHeldPeak > 0) {
    log(horizonH, `Metering held up to ${meterHeldPeak.toFixed(0)} trucks upstream (virtual queue) — physical gate peak ${gateBacklogPeak.toFixed(0)}`);
  }
  log(horizonH, `Horizon end — corridor delay ${corridorDelayVehH.toFixed(0)} veh·h accrued vs free flow`);

  return {
    kpis: {
      queue_peak: queuePeak,
      recovery_h: +recoveryH.toFixed(1),
      gate_backlog_peak: +gateBacklogPeak.toFixed(0),
      corridor_delay_h: +corridorDelayVehH.toFixed(0),
    },
    timeline,
  };
}

// ---------------------------------------------------------------------------
// 6. Asset lifecycle — Weibull hazard on cranes + maintenance what-if (FR-SIM-003)
// ---------------------------------------------------------------------------

function assetLifecycle(input: ModelInput): ModelResult {
  const { world, parameters: p, horizonH } = input;
  const rng = new Rng(`${input.seed}:asset:${input.replication}`);
  const timeline: TimelineEvent[] = [];
  const intervalH = num(p, 'maintenance_interval_d', 120) * 24;
  const windowH = num(p, 'window_duration_h', 24);
  const beta = num(p, 'weibull_beta', 2.1);

  const cranes = world.entities.filter((e) => e.entity_id.startsWith('twn-qc-'));
  let uptimeH = 0;
  let unplannedH = 0;
  const totalH = cranes.length * horizonH;

  for (const crane of cranes) {
    const ci = Number(crane.properties.condition_index ?? 80);
    const etaH = (150 + (ci - 70) * 4) * 24; // characteristic life scales with condition (A-009)
    let t = 0;
    while (t < horizonH) {
      const cycleEnd = Math.min(t + intervalH, horizonH);
      let cursor = t;
      while (cursor < cycleEnd) {
        const u = Math.max(rng.next(), 1e-12);
        const tFail = etaH * Math.pow(-Math.log(u), 1 / beta);
        if (cursor + tFail < cycleEnd) {
          uptimeH += tFail;
          const repairH = rng.range(24, 72);
          const applied = Math.min(repairH, horizonH - (cursor + tFail));
          unplannedH += Math.max(0, applied);
          if (input.replication === 0 && timeline.length < 40) {
            timeline.push({ t_h: +(cursor + tFail).toFixed(1), event: `${crane.display_name} unplanned failure (Weibull beta=${beta}) — repair ${repairH.toFixed(0)} h` });
          }
          cursor += tFail + applied;
        } else {
          uptimeH += Math.max(0, cycleEnd - cursor);
          cursor = cycleEnd;
        }
      }
      // planned maintenance window at cycle end (if it fits in horizon)
      if (cycleEnd < horizonH) {
        const w = Math.min(windowH, horizonH - cycleEnd);
        if (input.replication === 0 && crane.entity_id === 'twn-qc-01' && timeline.length < 40) {
          timeline.push({ t_h: +cycleEnd.toFixed(1), event: `Planned maintenance window (${windowH} h) — fleet cadence every ${(intervalH / 24).toFixed(0)} d` });
        }
        t = cycleEnd + w;
      } else {
        t = cycleEnd;
      }
    }
  }

  if (input.replication === 0) {
    timeline.push({
      t_h: horizonH,
      event: `Horizon end — ${cranes.length} cranes, cadence ${(intervalH / 24).toFixed(0)} d / window ${windowH} h, fleet availability ${((100 * uptimeH) / totalH).toFixed(2)}% (replication 1)`,
    });
  }
  return {
    kpis: {
      fleet_availability_pct: +((100 * uptimeH) / totalH).toFixed(2),
      unplanned_downtime_h: +unplannedH.toFixed(0),
    },
    timeline,
  };
}
