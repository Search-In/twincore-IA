/**
 * Live-channel frame builders. Each function derives one channel's payload from
 * the deterministic world at the platform clock's current instant, so the same
 * frame can be pushed over /ws by the simulator timers (demo-lite) or served
 * on demand from GET /api/v1/live/snapshot (serverless profile, WS-less proxies).
 */

import { channelsFor, vesselStateAt, callStatusAt, type DataMode, type TelemetryPoint } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';

export function clockFrame(ctx: PlatformContext) {
  return { ...ctx.clock.state(), platform_time: new Date(ctx.clock.nowMs()).toISOString() };
}

function samplePoint(ctx: PlatformContext, entityId: string, channel: string): TelemetryPoint | null {
  return ctx.telemetry.latest(entityId, channel) ?? null;
}

function idsWithPrefix(ctx: PlatformContext, prefix: string): string[] {
  return ctx.world.entities.filter((e) => e.entity_id.startsWith(prefix)).map((e) => e.entity_id);
}

/** Fast-tick AIS frame: every vessel's kinematic state at platform time. */
export function aisFrame(ctx: PlatformContext) {
  const t = ctx.clock.nowMs();
  const dm: DataMode = 'SIMULATED';
  const vessels = idsWithPrefix(ctx, 'twn-vsl-').map((id) => {
    const st = vesselStateAt(ctx.world, id, t);
    return { entity_id: id, name: ctx.stores.entities.get(id)?.display_name, ...st, pos: st.pos, data_mode: dm };
  });
  return { t: new Date(t).toISOString(), mode: ctx.clock.state().mode, vessels };
}

/** Fast-tick telemetry frame: tide/met stations + active quay cranes. */
export function telemetryFrame(ctx: PlatformContext) {
  const t = ctx.clock.nowMs();
  const stationIds = ctx.world.entities
    .filter((e) => e.types.some((ty) => ['port.TideStation', 'port.MetStation'].includes(ty)))
    .map((e) => e.entity_id);
  const points: TelemetryPoint[] = [];
  for (const id of [...stationIds, ...idsWithPrefix(ctx, 'twn-qc-')]) {
    for (const ch of channelsFor(id)) {
      const p = samplePoint(ctx, id, ch);
      if (p) points.push(p);
    }
  }
  return { t: new Date(t).toISOString(), mode: ctx.clock.state().mode, points };
}

/** Slow-tick frame: berth/yard/gate/corridor occupancy and queue states. */
export function telemetrySlowFrame(ctx: PlatformContext) {
  const t = ctx.clock.nowMs();
  const points: TelemetryPoint[] = [];
  const slowIds = [
    ...idsWithPrefix(ctx, 'twn-gate-'),
    ...idsWithPrefix(ctx, 'twn-corridor-'),
    ...idsWithPrefix(ctx, 'twn-berth-'),
    ...idsWithPrefix(ctx, 'twn-yard-'),
  ];
  for (const id of slowIds) {
    for (const ch of channelsFor(id)) {
      const p = samplePoint(ctx, id, ch);
      if (p) points.push(p);
    }
  }
  return { t: new Date(t).toISOString(), mode: ctx.clock.state().mode, points };
}

/** Port calls within the ±48 h window around platform time, with derived status. */
export function portCallsFrame(ctx: PlatformContext) {
  const t = ctx.clock.nowMs();
  const calls = ctx.world.calls
    .filter((c) => c.etd > t - 48 * 3600_000 && c.eta < t + 48 * 3600_000)
    .map((c) => ({ ...c, status: callStatusAt(c, t) }));
  return { t: new Date(t).toISOString(), mode: ctx.clock.state().mode, calls };
}

/** Channels servable on demand (periodic, stateless derivations of the world). */
export const SNAPSHOT_CHANNELS = {
  clock: clockFrame,
  ais: aisFrame,
  telemetry: telemetryFrame,
  'telemetry-slow': telemetrySlowFrame,
  'port-calls': portCallsFrame,
} as const;
