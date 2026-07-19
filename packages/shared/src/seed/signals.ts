/**
 * Deterministic telemetry signal engine.
 * Every simulated channel is a pure function of (world, entity, channel, t) —
 * so LIVE ticks, REPLAY windows, 90-day history and continuous aggregates all
 * derive from one source of truth (single clock doctrine, §10.4). SIMULATED-stamped
 * at every egress (INV-1); believable 24/7 rhythms per §18 (tidal cycle, day/night
 * gate peaks, weekly pattern, monsoon-ish weather spells).
 */

import { Rng, hashSeed } from './rng.js';
import { alongLine, type LonLat } from './geo.js';
import type { VesselCall, World } from './world.js';

const H = 3600_000;
const IST_OFFSET_MS = 5.5 * H; // workspace-local rhythm (Asia/Kolkata), storage stays UTC

/** Smooth deterministic noise: value-noise over time buckets, seeded per key. */
export function smoothNoise(key: string, tMs: number, periodMs: number): number {
  const k = hashSeed(key);
  const bucket = Math.floor(tMs / periodMs);
  const frac = (tMs - bucket * periodMs) / periodMs;
  const v0 = new Rng(k ^ bucket).next();
  const v1 = new Rng(k ^ (bucket + 1)).next();
  const s = frac * frac * (3 - 2 * frac); // smoothstep
  return v0 + (v1 - v0) * s; // [0,1)
}

function localHour(tMs: number): number {
  return ((tMs + IST_OFFSET_MS) / H) % 24;
}
function dayOfWeek(tMs: number): number {
  return Math.floor((tMs + IST_OFFSET_MS) / (24 * H) + 4) % 7; // 1970-01-01 = Thursday
}

/** Weather regime: slow-moving spells; occasionally squally (drives the monsoon narrative). */
export function weatherSeverity(world: World, tMs: number): number {
  const base = smoothNoise(`${world.seed}:weather`, tMs, 8 * H); // 8-hour spells
  const squall = smoothNoise(`${world.seed}:squall`, tMs, 90 * 60_000);
  return Math.min(1, base * 0.75 + (squall > 0.82 ? (squall - 0.82) * 3.2 : 0));
}

// ---------------- Marine environment ----------------

export function tideLevel(world: World, stationId: string, tMs: number): number {
  const phase = stationId.endsWith('t2') ? 0.35 : 0; // basin lags entrance slightly
  const tHr = tMs / H;
  const m2 = 1.15 * Math.sin(((2 * Math.PI) / 12.42) * (tHr - phase));
  const s2 = 0.45 * Math.sin(((2 * Math.PI) / 12.0) * (tHr - phase) + 1.1);
  const surge = (weatherSeverity(world, tMs) - 0.3) * 0.35;
  const noise = (smoothNoise(`${world.seed}:${stationId}:tn`, tMs, 10 * 60_000) - 0.5) * 0.08;
  return +(2.6 + m2 + s2 + surge + noise).toFixed(3); // ~1.0–4.5 m above chart datum
}

export function currentSpeed(world: World, stationId: string, tMs: number): number {
  const tHr = tMs / H;
  const flow = Math.abs(Math.cos(((2 * Math.PI) / 12.42) * tHr)); // max at mid-tide
  return +(0.4 + flow * 2.1 + (smoothNoise(`${world.seed}:${stationId}:cs`, tMs, 15 * 60_000) - 0.5) * 0.3).toFixed(2);
}

export function windSpeed(world: World, stationId: string, tMs: number): number {
  const sev = weatherSeverity(world, tMs);
  const seaBreeze = Math.max(0, Math.sin(((localHour(tMs) - 10) / 10) * Math.PI)) * 2.5; // afternoon onshore breeze
  const gust = smoothNoise(`${world.seed}:${stationId}:wg`, tMs, 5 * 60_000);
  return +(3 + seaBreeze + sev * 16 + gust * 2.2).toFixed(1); // m/s; squalls reach ~22+
}

export function windDir(world: World, stationId: string, tMs: number): number {
  const base = 250 + (smoothNoise(`${world.seed}:${stationId}:wd`, tMs, 3 * H) - 0.5) * 70; // WSW prevailing
  return Math.round((base + 360) % 360);
}

export function visibilityKm(world: World, tMs: number): number {
  const sev = weatherSeverity(world, tMs);
  const haze = smoothNoise(`${world.seed}:vis`, tMs, 4 * H) * 3;
  return +Math.max(0.4, 18 - sev * 15 - haze).toFixed(1);
}

export function rainRate(world: World, tMs: number): number {
  const sev = weatherSeverity(world, tMs);
  if (sev < 0.45) return 0;
  return +((sev - 0.45) * 55 * (0.5 + smoothNoise(`${world.seed}:rain`, tMs, 30 * 60_000))).toFixed(1);
}

export function aqiPm25(world: World, tMs: number): number {
  const hr = localHour(tMs);
  const traffic = hr > 6 && hr < 22 ? 22 : 8; // gate/corridor activity contribution
  const washout = rainRate(world, tMs) > 2 ? -18 : 0;
  return Math.round(Math.max(12, 38 + traffic + washout + (smoothNoise(`${world.seed}:aqi`, tMs, 2 * H) - 0.5) * 24));
}

// ---------------- Vessels / AIS ----------------

export type VesselPhase = 'at_sea' | 'anchored' | 'inbound' | 'alongside' | 'departing';

export interface VesselState {
  vessel_id: string;
  phase: VesselPhase;
  pos: LonLat;
  sog_kn: number;
  cog_deg: number;
  heading_deg: number;
  call?: VesselCall;
  berth_id?: string;
}

const INBOUND_MIN = 100 * 60_000; // channel transit ≈ 100 min
const DEPART_MIN = 80 * 60_000;

function anchoragePos(world: World, vesselId: string): LonLat {
  const r = new Rng(`${world.seed}:anch:${vesselId}`);
  const a = world.entities.find((e) => e.entity_id === (r.next() > 0.5 ? 'twn-anch-a1' : 'twn-anch-a2'));
  if (a?.geometry?.kind === 'polygon') {
    const ring = a.geometry.coordinates[0];
    const [minx, maxx] = [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[0]))];
    const [miny, maxy] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))];
    return [r.range(minx + (maxx - minx) * 0.2, maxx - (maxx - minx) * 0.2), r.range(miny + (maxy - miny) * 0.2, maxy - (maxy - miny) * 0.2)];
  }
  return [world.origin[0] - 0.09, world.origin[1] + 0.015];
}

function seaHoldPos(world: World, vesselId: string): LonLat {
  const r = new Rng(`${world.seed}:sea:${vesselId}`);
  return [world.origin[0] - 0.13 - r.range(0, 0.05), world.origin[1] + r.range(-0.055, 0.04)];
}

function berthPos(world: World, berthId: string): LonLat {
  const b = world.entities.find((e) => e.entity_id === berthId);
  if (b?.geometry?.kind === 'polygon') {
    const ring = b.geometry.coordinates[0];
    return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  }
  return world.origin;
}

/** Deterministic vessel kinematics at time t, derived purely from the call schedule. */
export function vesselStateAt(world: World, vesselId: string, tMs: number): VesselState {
  const calls = world.calls.filter((c) => c.vessel_id === vesselId);
  const inboundRoute = (berthId: string): LonLat[] => [...world.routes.channel, ...(world.routes.berthApproach[berthId] ?? []), berthPos(world, berthId)];

  for (const c of calls) {
    // alongside
    if (tMs >= c.etb && tMs < c.etd) {
      const p = berthPos(world, c.berth_id);
      return { vessel_id: vesselId, phase: 'alongside', pos: p, sog_kn: 0, cog_deg: 0, heading_deg: 0, call: c, berth_id: c.berth_id };
    }
    // inbound transit
    if (tMs >= c.etb - INBOUND_MIN && tMs < c.etb) {
      const f = (tMs - (c.etb - INBOUND_MIN)) / INBOUND_MIN;
      const { pos, heading } = alongLine(inboundRoute(c.berth_id), f);
      const sog = 9.5 * (1 - f * 0.75); // slows towards berth
      return { vessel_id: vesselId, phase: 'inbound', pos, sog_kn: +sog.toFixed(1), cog_deg: heading, heading_deg: heading, call: c, berth_id: c.berth_id };
    }
    // anchored awaiting berth window
    if (tMs >= c.eta && tMs < c.etb - INBOUND_MIN) {
      const p = anchoragePos(world, vesselId);
      const swing = smoothNoise(`${world.seed}:${vesselId}:swing`, tMs, 20 * 60_000) * 360;
      return { vessel_id: vesselId, phase: 'anchored', pos: p, sog_kn: 0.1, cog_deg: swing, heading_deg: swing, call: c };
    }
    // departing
    if (tMs >= c.etd && tMs < c.etd + DEPART_MIN) {
      const f = (tMs - c.etd) / DEPART_MIN;
      const route = inboundRoute(c.berth_id).slice().reverse();
      const { pos, heading } = alongLine(route, f);
      return { vessel_id: vesselId, phase: 'departing', pos, sog_kn: +(4 + 8 * f).toFixed(1), cog_deg: heading, heading_deg: heading, call: c };
    }
  }
  const p = seaHoldPos(world, vesselId);
  const drift = smoothNoise(`${world.seed}:${vesselId}:drift`, tMs, 30 * 60_000) * 360;
  return { vessel_id: vesselId, phase: 'at_sea', pos: p, sog_kn: 0.2, cog_deg: drift, heading_deg: drift };
}

export function callStatusAt(c: VesselCall, tMs: number): string {
  if (tMs < c.eta) return 'announced';
  if (tMs < c.etb - INBOUND_MIN) return 'anchored';
  if (tMs < c.etb) return 'inbound';
  if (tMs < c.etd) return 'alongside';
  return 'departed';
}

// ---------------- Quay cranes (OPC-UA simulated PLCs) ----------------

function craneBerth(world: World, qcId: string): string | undefined {
  return world.relationships.find((r) => r.type === 'servedBy' && r.from_entity === qcId)?.to_entity;
}

function craneActive(world: World, qcId: string, tMs: number): boolean {
  const berthId = craneBerth(world, qcId);
  if (!berthId) return false;
  return world.calls.some((c) => c.berth_id === berthId && tMs >= c.etb && tMs < c.etd);
}

export function craneSignal(world: World, qcId: string, channel: string, tMs: number): number {
  const active = craneActive(world, qcId, tMs);
  const cycleMs = 128_000; // ~28 moves/hr
  const phase = ((tMs + hashSeed(qcId) % 60_000) % cycleMs) / cycleMs;
  switch (channel) {
    case 'spreader_height': {
      if (!active) return 41; // parked, boom up
      const hoist = phase < 0.5 ? Math.sin(phase * 2 * Math.PI) : Math.sin((phase - 0.5) * 2 * Math.PI);
      return +(6 + Math.abs(hoist) * 30).toFixed(2);
    }
    case 'hoist_load': {
      if (!active) return 0;
      const laden = smoothNoise(`${qcId}:laden`, Math.floor(tMs / cycleMs) * cycleMs, cycleMs) > 0.35;
      return phase > 0.15 && phase < 0.6 && laden ? +(18 + smoothNoise(`${qcId}:w`, tMs, cycleMs) * 22).toFixed(1) : 2.1;
    }
    case 'trolley_pos':
      return active ? +(8 + Math.abs(Math.sin(phase * Math.PI)) * 55).toFixed(1) : 12;
    case 'moves_count': {
      // cumulative moves since call start
      const berthId = craneBerth(world, qcId);
      const call = world.calls.find((c) => c.berth_id === berthId && tMs >= c.etb && tMs < c.etd);
      if (!call) return 0;
      const rate = 22 + smoothNoise(`${qcId}:rate`, tMs, 2 * H) * 8; // moves/hr with drift
      return Math.floor(((tMs - call.etb) / H) * rate * (1 - weatherSeverity(world, tMs) * 0.35));
    }
    case 'alarm_active': {
      const sev = weatherSeverity(world, tMs);
      return active && sev > 0.72 ? 1 : smoothNoise(`${qcId}:alarm`, tMs, 40 * 60_000) > 0.965 ? 1 : 0;
    }
    default:
      return 0;
  }
}

// ---------------- Berth / yard / gate / corridor ----------------

export function berthOccupancy(world: World, berthId: string, tMs: number): number {
  return world.calls.some((c) => c.berth_id === berthId && tMs >= c.etb && tMs < c.etd) ? 100 : 0;
}

export function yardUtilization(world: World, blockId: string, tMs: number): number {
  const base = 48 + (hashSeed(blockId) % 25);
  const weekly = dayOfWeek(tMs) >= 5 ? -6 : 3;
  const drift = (smoothNoise(`${world.seed}:${blockId}:yu`, tMs, 6 * H) - 0.5) * 18;
  return Math.round(Math.min(96, Math.max(15, base + weekly + drift)));
}

/** Gate demand curve: day/night peaks (10:00 and 20:00 local), weekday >> Sunday. */
export function gateDemandPerHour(world: World, tMs: number): number {
  const hr = localHour(tMs);
  const peak1 = Math.exp(-((hr - 10.5) ** 2) / 8);
  const peak2 = Math.exp(-((hr - 20) ** 2) / 6);
  const dow = dayOfWeek(tMs);
  const dowFactor = dow === 0 ? 0.45 : dow === 6 ? 0.75 : 1;
  const weather = 1 - weatherSeverity(world, tMs) * 0.3;
  return 40 + 210 * (peak1 * 0.9 + peak2 * 0.7) * dowFactor * weather;
}

export function gateQueueLen(world: World, laneId: string, tMs: number): number {
  const demand = gateDemandPerHour(world, tMs) / 4; // per lane
  const capacity = 52; // txns/hr/lane
  const pressure = Math.max(0, demand - capacity * 0.82);
  const noise = smoothNoise(`${world.seed}:${laneId}:q`, tMs, 12 * 60_000) * 6;
  return Math.round(Math.min(120, pressure * 0.9 + noise));
}

export function gateTxnPerHour(world: World, laneId: string, tMs: number): number {
  return Math.round(Math.min(52, gateDemandPerHour(world, tMs) / 4 + (smoothNoise(`${world.seed}:${laneId}:tx`, tMs, 20 * 60_000) - 0.5) * 8));
}

export function corridorSpeed(world: World, segId: string, tMs: number): number {
  const segNo = parseInt(segId.slice(-2), 10) || 1;
  const freeFlow = segNo <= 4 ? 62 : 74; // urban vs highway stretch
  const hr = localHour(tMs);
  const rush = Math.exp(-((hr - 9.5) ** 2) / 5) + Math.exp(-((hr - 19) ** 2) / 5);
  const gateCoupling = gateDemandPerHour(world, tMs) / 250; // port traffic loads first segments hardest
  const load = rush * 0.55 + (segNo <= 5 ? gateCoupling * 0.5 : gateCoupling * 0.2);
  const rain = rainRate(world, tMs) > 4 ? 0.15 : 0;
  const noise = (smoothNoise(`${world.seed}:${segId}:v`, tMs, 15 * 60_000) - 0.5) * 8;
  return +Math.max(9, freeFlow * (1 - Math.min(0.8, load + rain)) + noise).toFixed(1);
}

export function corridorFlow(world: World, segId: string, tMs: number): number {
  const segNo = parseInt(segId.slice(-2), 10) || 1;
  const decay = 1 - (segNo - 1) * 0.05; // traffic disperses along corridor
  return Math.round(gateDemandPerHour(world, tMs) * 3.2 * decay);
}

export function corridorLos(world: World, segId: string, tMs: number): number {
  const v = corridorSpeed(world, segId, tMs);
  const segNo = parseInt(segId.slice(-2), 10) || 1;
  const ff = segNo <= 4 ? 62 : 74;
  const ratio = v / ff;
  return ratio > 0.85 ? 1 : ratio > 0.7 ? 2 : ratio > 0.55 ? 3 : ratio > 0.4 ? 4 : ratio > 0.25 ? 5 : 6; // LOS A–F
}

export function atonLampOk(world: World, atonId: string, tMs: number): number {
  return smoothNoise(`${world.seed}:${atonId}:lamp`, tMs, 24 * H) > 0.985 ? 0 : 1;
}

// ---------------- Unified accessor ----------------

/** Resolve any (entity, channel) to its deterministic simulated value at t. */
export function channelValue(world: World, entityId: string, channel: string, tMs: number): number | undefined {
  if (entityId.startsWith('twn-tide')) {
    if (channel === 'water_level') return tideLevel(world, entityId, tMs);
    if (channel === 'current_speed') return currentSpeed(world, entityId, tMs);
  }
  if (entityId.startsWith('twn-met') || entityId.startsWith('twn-aq')) {
    if (channel === 'wind_speed') return windSpeed(world, entityId, tMs);
    if (channel === 'wind_dir') return windDir(world, entityId, tMs);
    if (channel === 'visibility') return visibilityKm(world, tMs);
    if (channel === 'rain_rate') return rainRate(world, tMs);
    if (channel === 'aqi_pm25') return aqiPm25(world, tMs);
  }
  if (entityId.startsWith('twn-qc-')) return craneSignal(world, entityId, channel, tMs);
  if (entityId.startsWith('twn-berth-') && channel === 'occupancy') return berthOccupancy(world, entityId, tMs);
  if (entityId.startsWith('twn-yard-') && channel === 'utilization') return yardUtilization(world, entityId, tMs);
  if (entityId.startsWith('twn-gate-')) {
    if (channel === 'queue_len') return gateQueueLen(world, entityId, tMs);
    if (channel === 'txn_per_hr') return gateTxnPerHour(world, entityId, tMs);
  }
  if (entityId.startsWith('twn-corridor-')) {
    if (channel === 'avg_speed') return corridorSpeed(world, entityId, tMs);
    if (channel === 'flow') return corridorFlow(world, entityId, tMs);
    if (channel === 'los_class') return corridorLos(world, entityId, tMs);
  }
  if (entityId.startsWith('twn-aton-') && channel === 'lamp_ok') return atonLampOk(world, entityId, tMs);
  if (entityId.startsWith('twn-vsl-') || entityId.startsWith('twn-tug-')) {
    const st = vesselStateAt(world, entityId, tMs);
    if (channel === 'sog') return st.sog_kn;
    if (channel === 'cog') return st.cog_deg;
    if (channel === 'heading') return st.heading_deg;
  }
  return undefined;
}

/** Channels each entity family emits (used by history API + live tick loop). */
export function channelsFor(entityId: string): string[] {
  if (entityId.startsWith('twn-tide')) return ['water_level', 'current_speed'];
  if (entityId.startsWith('twn-aq')) return ['aqi_pm25'];
  if (entityId.startsWith('twn-met')) return ['wind_speed', 'wind_dir', 'visibility', 'rain_rate'];
  if (entityId.startsWith('twn-qc-')) return ['spreader_height', 'hoist_load', 'trolley_pos', 'moves_count', 'alarm_active'];
  if (entityId.startsWith('twn-berth-')) return ['occupancy'];
  if (entityId.startsWith('twn-yard-')) return ['utilization'];
  if (entityId.startsWith('twn-gate-')) return ['queue_len', 'txn_per_hr'];
  if (entityId.startsWith('twn-corridor-')) return ['avg_speed', 'flow', 'los_class'];
  if (entityId.startsWith('twn-aton-')) return ['lamp_ok'];
  if (entityId.startsWith('twn-vsl-') || entityId.startsWith('twn-tug-')) return ['sog', 'cog', 'heading'];
  return [];
}

export function unitFor(channel: string): string {
  const units: Record<string, string> = {
    water_level: 'm', current_speed: 'kn', wind_speed: 'm/s', wind_dir: 'deg', visibility: 'km',
    rain_rate: 'mm/h', aqi_pm25: 'ug/m3', spreader_height: 'm', hoist_load: 't', trolley_pos: 'm',
    moves_count: '1', alarm_active: '1', occupancy: '%', utilization: '%', queue_len: '1',
    txn_per_hr: '1/h', avg_speed: 'km/h', flow: '1/h', los_class: '1', lamp_ok: '1',
    sog: 'kn', cog: 'deg', heading: 'deg',
  };
  return units[channel] ?? '1';
}
