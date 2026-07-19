"""
sim-svc — SimPy 4 simulation workers (FR-SIM-002/010, D1-2 engine parity).

FastAPI wrapper over real SimPy discrete-event models for:
  * port.berth_allocation   — berth Resources, LOA/draft/kind compatibility,
                              tide-window gating process, seeded service times
  * port.monsoon_disruption — weather process suspends pilotage, queue growth,
                              priority recovery, coupled landside backlog

The orchestrator (services/orchestrator-svc/src/sim.ts) probes /healthz with a
300 ms budget and POSTs the run spec here when reachable; otherwise it falls
back to its in-process ts-des models. The response returns per-replication KPI
samples so the TypeScript side computes mean/CI identically for both engines.
All outputs are SIMULATED under stated assumptions (A-001..A-010).
"""

import math
import random
from typing import Any, Optional

import simpy
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="twincore-sim-svc", version="1.0.0")

H_PER_DAY = 24.0
SUPPORTED = {"port.berth_allocation", "port.monsoon_disruption"}


class CallSpec(BaseModel):
    etb: float  # hours from sim start
    etd: float
    arr: float = 0.0
    berth_id: str
    loa: float = 220.0
    draft: float = 11.0
    kind: str = "container"
    moves: int = 0
    vessel: str = "vessel"


class BerthSpec(BaseModel):
    berth_id: str
    length_m: float = 300.0
    draft_m: float = 12.0
    kind: str = "container"


class RunSpec(BaseModel):
    scenario_type_id: str
    parameters: dict[str, Any] = Field(default_factory=dict)
    seed: int = 1
    replications: int = 10
    horizon_hours: float = 168.0
    sim_start_ms: float = 0.0
    calls: list[CallSpec] = Field(default_factory=list)
    berths: list[BerthSpec] = Field(default_factory=list)


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok", "engine": "simpy", "simpy_version": simpy.__version__}


def tide_level(sim_start_ms: float, t_h: float) -> float:
    """Same M2+S2 harmonic as the shared TS signal engine (surge/noise omitted —
    documented approximation; the gate threshold behaviour is identical)."""
    t_hr = sim_start_ms / 3_600_000.0 + t_h
    m2 = 1.15 * math.sin((2 * math.pi / 12.42) * t_hr)
    s2 = 0.45 * math.sin((2 * math.pi / 12.0) * t_hr + 1.1)
    return 2.6 + m2 + s2


def gate_demand_per_hour(sim_start_ms: float, t_h: float) -> float:
    """Double-peak day curve (10:30 / 20:00 IST) with Sunday factor — A-006."""
    ist_h = ((sim_start_ms / 3_600_000.0 + t_h) + 5.5) % 24.0
    dow = int(((sim_start_ms / 3_600_000.0 + t_h + 5.5) / 24.0 + 4)) % 7
    peak1 = math.exp(-((ist_h - 10.5) ** 2) / 8)
    peak2 = math.exp(-((ist_h - 20.0) ** 2) / 6)
    dow_factor = 0.45 if dow == 0 else (0.75 if dow == 6 else 1.0)
    return 40 + 210 * (peak1 * 0.9 + peak2 * 0.7) * dow_factor


def kind_compatible(vessel_kind: str, berth_kind: str) -> bool:
    return {"container": "container", "bulk": "bulk", "tanker": "liquid"}.get(vessel_kind) == berth_kind


def corridor_background_frac(sim_start_ms: float, t_h: float) -> float:
    """Background (non-port) urban traffic as a fraction of segment capacity —
    twin rush peaks 09:30/19:00 IST (same model input as the ts-des engine)."""
    ist_h = (sim_start_ms / 3_600_000.0 + t_h + 5.5) % 24.0
    rush = math.exp(-((ist_h - 9.5) ** 2) / 5) + math.exp(-((ist_h - 19.0) ** 2) / 5)
    return 0.42 + 0.38 * min(1.0, rush)


# ---------------------------------------------------------------------------
# Berth allocation (SimPy: one Resource per berth, tide gate process)
# ---------------------------------------------------------------------------

def run_berth_allocation(spec: RunSpec, rep: int, log: Optional[list]) -> dict[str, float]:
    rng = random.Random(f"{spec.seed}:berth:{rep}")
    p = spec.parameters
    factor = float(p.get("service_time_factor", 1.0))
    tide_enforced = bool(p.get("tide_window_enforced", True))
    closed = set(p.get("berths_closed", []) or [])
    horizon = spec.horizon_hours

    env = simpy.Environment()
    berths = [b for b in spec.berths if b.berth_id not in closed]
    if not berths:
        return {"avg_wait_h": 0.0, "berth_occupancy_pct": 0.0, "max_queue": 0.0}
    resources = {b.berth_id: simpy.Resource(env, capacity=1) for b in berths}

    waits: list[float] = []
    busy_h = {b.berth_id: 0.0 for b in berths}
    queue_len = [0]
    max_queue = [0]

    def emit(t_h: float, event: str) -> None:
        if log is not None and len(log) < 60:
            log.append({"t_h": round(t_h, 2), "event": event})

    def wait_for_tide(env: simpy.Environment):
        while tide_enforced and tide_level(spec.sim_start_ms, env.now) <= 3.2:
            yield env.timeout(0.25)

    def arrivals_mode() -> list[CallSpec]:
        if p.get("arrival_mode", "schedule") == "poisson":
            rate_h = float(p.get("arrival_rate_per_day", 6)) / H_PER_DAY
            out: list[CallSpec] = []
            t = rng.expovariate(rate_h)
            i = 0
            while t < horizon:
                i += 1
                kind = "container" if rng.random() < 0.6 else ("bulk" if rng.random() < 0.62 else "tanker")
                service = rng.uniform(16, 34) if kind == "container" else rng.uniform(30, 54)
                out.append(CallSpec(
                    etb=t, etd=t + service, arr=t, berth_id="", vessel=f"Arrival {i} ({kind})",
                    loa=rng.uniform(180, 335) if kind == "container" else rng.uniform(140, 240),
                    draft=rng.uniform(9, 14), kind=kind,
                ))
                t += rng.expovariate(rate_h)
            return out
        return spec.calls

    def vessel(env: simpy.Environment, c: CallSpec):
        yield env.timeout(max(0.0, c.arr))
        arrived = env.now
        queue_len[0] += 1
        max_queue[0] = max(max_queue[0], queue_len[0])
        emit(arrived, f"{c.vessel} arrives (LOA {c.loa:.0f} m, draft {c.draft:.1f} m)")
        service = max(0.5, (c.etd - c.etb)) * factor * rng.uniform(0.9, 1.1)
        candidates = [b for b in berths if kind_compatible(c.kind, b.kind) and b.length_m >= c.loa and b.draft_m >= c.draft]
        if not candidates:
            queue_len[0] -= 1
            waits.append(min(horizon - arrived, 24.0))
            return
        # request every compatible berth; take the first grant, release the rest
        reqs = {b.berth_id: resources[b.berth_id].request() for b in candidates}
        got = yield simpy.AnyOf(env, list(reqs.values()))
        chosen = next(bid for bid, r in reqs.items() if r in got.events)
        for bid, r in reqs.items():
            if bid != chosen and r not in got.events:
                r.cancel()
            elif bid != chosen:
                resources[bid].release(r)
        if tide_enforced and tide_level(spec.sim_start_ms, env.now) <= 3.2:
            emit(env.now, f"{c.vessel} holds for tide window (level <= 3.2 m)")
            yield from wait_for_tide(env)
        queue_len[0] -= 1
        wait = env.now - arrived
        waits.append(wait)
        emit(env.now, f"{c.vessel} berths at {chosen[-2:].upper()} — waited {wait:.1f} h, service {service:.1f} h")
        start = env.now
        yield env.timeout(service)
        busy_h[chosen] += min(env.now, horizon) - min(start, horizon)
        resources[chosen].release(reqs[chosen])

    for c in arrivals_mode():
        if 0 <= c.etb < horizon:
            env.process(vessel(env, c))
    env.run(until=horizon)

    avg_wait = sum(waits) / len(waits) if waits else 0.0
    occupancy = 100.0 * sum(busy_h.values()) / (len(berths) * horizon)
    emit(horizon, f"Horizon end — {len(waits)} vessels handled, peak queue {max_queue[0]}")
    return {
        "avg_wait_h": round(avg_wait, 2),
        "berth_occupancy_pct": round(min(100.0, occupancy), 1),
        "max_queue": float(max_queue[0]),
    }


# ---------------------------------------------------------------------------
# Monsoon disruption chain (SimPy weather process + coupled landside)
# ---------------------------------------------------------------------------

def run_monsoon(spec: RunSpec, rep: int, log: Optional[list]) -> dict[str, float]:
    rng = random.Random(f"{spec.seed}:monsoon:{rep}")
    p = spec.parameters
    squall_start = 6.0
    squall_dur = float(p.get("squall_duration_h", 4))
    wind_limit = float(p.get("pilotage_wind_limit_ms", 17))
    priority = str(p.get("recovery_priority", "fifo"))
    metering = bool(p.get("gate_metering", False))
    horizon = spec.horizon_hours
    GATE_CAP = 4 * 52.0
    TRANSIT_H = 1.7  # inbound pilotage transit; overlapping berthings are pushed
    squall_end = squall_start + squall_dur

    def emit(t_h: float, event: str) -> None:
        if log is not None and len(log) < 60:
            log.append({"t_h": round(t_h, 2), "event": event})

    env = simpy.Environment()
    suspended = [False]
    # movement = (etb_or_etd, moves, kind); departures hold berths and consume recovery slots
    plan: list[tuple[float, float, str, str]] = []
    delayed: list[tuple[float, float]] = []  # (ready_h, moves)
    for c in spec.calls:
        if 0 <= c.etb < horizon:
            plan.append((c.etb, float(c.moves), "arrival", c.vessel))
        if 0 <= c.etd < horizon:
            plan.append((c.etd, 0.0, "departure", c.vessel))
        # alongside deficit: crane ops stop in the squall — those moves shift later
        overlap = max(0.0, min(c.etd, squall_end) - max(c.etb, squall_start))
        if overlap > 0 and c.moves > 0:
            rate = c.moves / max(1.0, c.etd - c.etb)
            lost = rate * overlap * rng.uniform(0.9, 1.1)
            delayed.append((squall_end, lost))
            emit(max(0.0, max(c.etb, squall_start)), f"{c.vessel} alongside: crane ops suspended {overlap:.1f} h — ~{lost:.0f} moves shift past the squall")
    plan.sort(key=lambda x: x[0])
    queue: list[tuple[float, float, str, str]] = []
    stats = {"queue_peak": 0, "recovery_h": 0.0, "recovered": False}
    squall_wind = wind_limit + rng.uniform(2.5, 6.5)

    def weather(env: simpy.Environment):
        yield env.timeout(squall_start)
        suspended[0] = True
        emit(env.now, f"Squall onset: wind {squall_wind:.1f} m/s > {wind_limit:.0f} m/s — pilotage suspended, quay cranes stopped (A-004, A-010)")
        yield env.timeout(squall_dur)
        suspended[0] = False
        emit(env.now, f"Squall clears — pilotage resumed, {len(queue)} movements queued")

    def scheduler(env: simpy.Environment):
        idx = 0
        while env.now < horizon:
            while idx < len(plan) and plan[idx][0] <= env.now:
                m = plan[idx]
                idx += 1
                transit_blocked = m[2] == "arrival" and (m[0] - TRANSIT_H) < squall_end and m[0] >= squall_start - TRANSIT_H
                if suspended[0] or transit_blocked or queue:
                    queue.append(m)
                    if m[2] == "arrival":
                        emit(env.now, f"{m[3]} joins the waiting queue — {sum(1 for q in queue if q[2] == 'arrival')} vessels held off the berths")
                    else:
                        emit(env.now, f"{m[3]} departure held — berth stays occupied")
            stats["queue_peak"] = max(stats["queue_peak"], sum(1 for q in queue if q[2] == "arrival"))
            yield env.timeout(0.25)

    def recovery(env: simpy.Environment):
        while env.now < horizon:
            if not suspended[0] and queue:
                if priority == "largest-first":
                    queue.sort(key=lambda m: -m[1])
                else:
                    queue.sort(key=lambda m: m[0])
                m = queue.pop(0)
                if m[2] == "arrival":
                    delayed.append((env.now + 2.0, m[1]))
                    emit(env.now, f"{m[3]} berths {env.now - m[0]:.1f} h late ({priority} recovery)")
                if not queue and not stats["recovered"]:
                    stats["recovered"] = True
                    stats["recovery_h"] = max(0.0, env.now - squall_end)
                    emit(env.now, f"Movement backlog cleared — recovery took {stats['recovery_h']:.1f} h after squall end")
                yield env.timeout(rng.uniform(0.6, 0.9))
            else:
                yield env.timeout(0.25)

    env.process(weather(env))
    env.process(scheduler(env))
    env.process(recovery(env))
    env.run(until=horizon)
    if not stats["recovered"] and queue:
        stats["recovery_h"] = horizon - squall_end

    # Landside coupling (deterministic hourly post-pass, same as ts-des)
    TRUCKS_PER_MOVE, SPREAD_H = 0.7, 12.0
    backlog, meter_buffer, backlog_peak, meter_held_peak, corridor_delay = 0.0, 0.0, 0.0, 0.0, 0.0
    for h in range(int(horizon)):
        extra = sum((m * TRUCKS_PER_MOVE) / SPREAD_H for (ready, m) in delayed if ready <= h < ready + SPREAD_H)
        demand = gate_demand_per_hour(spec.sim_start_ms, h) + extra
        if metering:
            # inflow above ~gate capacity waits upstream (virtual queue at truck parks)
            meter_buffer += max(0.0, demand - GATE_CAP * 0.98)
            demand = min(demand, GATE_CAP * 0.98)
            headroom = max(0.0, GATE_CAP * 0.98 - demand)
            release = min(meter_buffer, headroom)
            demand += release
            meter_buffer -= release
            meter_held_peak = max(meter_held_peak, meter_buffer)
        backlog = max(0.0, backlog + demand - GATE_CAP)
        backlog_peak = max(backlog_peak, backlog)
        port_flow = (demand + backlog * 0.3) * 3.2
        for seg in range(1, 5):
            capacity = 6 * 900.0
            bg = corridor_background_frac(spec.sim_start_ms, h) * capacity
            flow = bg + port_flow * (1 - (seg - 1) * 0.05)
            vc = flow / capacity
            t0 = 1.5 / 62.0
            corridor_delay += (t0 * (1 + 0.15 * vc ** 4) - t0) * flow
    if metering and meter_held_peak > 0:
        emit(horizon, f"Metering held up to {meter_held_peak:.0f} trucks upstream (virtual queue) — physical gate peak {backlog_peak:.0f}")
    emit(horizon, f"Horizon end — corridor delay {corridor_delay:.0f} veh·h accrued vs free flow")

    return {
        "queue_peak": float(stats["queue_peak"]),
        "recovery_h": round(stats["recovery_h"], 1),
        "gate_backlog_peak": round(backlog_peak, 0),
        "corridor_delay_h": round(corridor_delay, 0),
    }


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@app.post("/run")
def run(spec: RunSpec) -> dict[str, Any]:
    if spec.scenario_type_id not in SUPPORTED:
        raise HTTPException(status_code=400, detail=f"sim-svc has SimPy models for {sorted(SUPPORTED)} only")
    n = max(1, min(25, spec.replications))
    model = run_berth_allocation if spec.scenario_type_id == "port.berth_allocation" else run_monsoon
    samples: dict[str, list[float]] = {}
    timeline: list[dict[str, Any]] = []
    for rep in range(n):
        kpis = model(spec, rep, timeline if rep == 0 else None)
        for k, v in kpis.items():
            samples.setdefault(k, []).append(v)
    return {
        "engine": "simpy",
        "scenario_type_id": spec.scenario_type_id,
        "replications": n,
        "samples": samples,
        "timeline": timeline,
        "data_mode": "SIMULATED",
        "note": "Simulated results under stated assumptions.",
    }
