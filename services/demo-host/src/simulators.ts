/**
 * Deterministic simulators (§4.2 `simulators`; TS in-process per ADR-0002).
 * Long-lived-host profile only: pushes the periodic channel frames over /ws on
 * the platform clock. The serverless profile serves the same frames on demand
 * from /api/v1/live/snapshot instead of running timers.
 */

import { maskPlate, type DataMode } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { aisFrame, clockFrame, portCallsFrame, telemetryFrame, telemetrySlowFrame } from './frames.js';

export function startSimulators(ctx: PlatformContext): void {
  const { world, clock, bus, push } = ctx;
  const topic = (kind: string) => `tw.${world.tenant_id}.${world.workspace_id}.${kind}`;
  const gateIds = world.entities.filter((e) => e.entity_id.startsWith('twn-gate-')).map((e) => e.entity_id);

  // Fast tick (2 s): AIS + station telemetry + active cranes.
  setInterval(() => {
    const ais = aisFrame(ctx);
    push('ais', ais);
    bus.publish(topic('telemetry'), 'ais.batch', { count: ais.vessels.length, data_mode: 'SIMULATED', source_id: 'sim://ais-replay', ingested_at: new Date().toISOString() });

    const tele = telemetryFrame(ctx);
    push('telemetry', tele);
    bus.publish(topic('telemetry'), 'telemetry.batch', { count: tele.points.length, data_mode: 'SIMULATED', source_id: 'sim://sensors', ingested_at: new Date().toISOString() });
  }, 2000);

  // Slow tick (10 s): berth/yard/gate/corridor states + port calls.
  setInterval(() => {
    push('telemetry-slow', telemetrySlowFrame(ctx));
    push('port-calls', portCallsFrame(ctx));
  }, 10_000);

  // Gate events (~ Poisson thinning on the demand curve) — feeds the Kafka-connector story.
  setInterval(() => {
    const t = clock.nowMs();
    const perSec = Math.max(0.005, gateDemand(t) / 3600);
    if (Math.random() < perSec * 5) {
      const lane = gateIds[Math.floor(Math.random() * gateIds.length)];
      const truck = world.entities.filter((e) => e.entity_id.startsWith('twn-trk-'))[Math.floor(Math.random() * 40)];
      const evt = {
        lane_id: lane, truck_id: truck?.entity_id,
        plate_masked: maskPlate(String(truck?.properties.plate ?? 'MH 00 XX 0000'), 'operator'),
        direction: Math.random() > 0.45 ? 'in' : 'out',
        ts: new Date(t).toISOString(), data_mode: 'SIMULATED' as DataMode, source_id: 'sim://gate-events', ingested_at: new Date().toISOString(),
      };
      push('gate-events', evt);
      bus.publish(topic('telemetry'), 'gate.event', evt);
    }
  }, 5000);

  // Clock heartbeat to WS (drives the global time scrubber).
  setInterval(() => push('clock', clockFrame(ctx)), 2000);
}

function gateDemand(t: number): number {
  const hr = ((t + 5.5 * 3600_000) / 3600_000) % 24;
  return 40 + 210 * (Math.exp(-((hr - 10.5) ** 2) / 8) * 0.9 + Math.exp(-((hr - 20) ** 2) / 6) * 0.7);
}
