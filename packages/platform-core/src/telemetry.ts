/**
 * Telemetry engine (demo profile): deterministic signal sampling + a recorded-point
 * overlay for live-wired connector data. History = pure function sampling, which is
 * what makes REPLAY and continuous-aggregate charts identical across restarts.
 * Compose profile: TimescaleDB hypertables + continuous aggregates (same contract).
 */

import { channelValue, unitFor, type TelemetryPoint, type World } from '@twincore/shared';
import type { TelemetryEngine } from './context.js';

export function createTelemetry(world: World, nowMs: () => number): TelemetryEngine {
  const recorded = new Map<string, TelemetryPoint[]>(); // `${entity}:${channel}` → points

  const key = (e: string, c: string) => `${e}:${c}`;

  return {
    latest(entityId, channel) {
      const rec = recorded.get(key(entityId, channel));
      if (rec && rec.length) return rec[rec.length - 1];
      const t = nowMs();
      const v = channelValue(world, entityId, channel, t);
      if (v === undefined) return undefined;
      return {
        entity_id: entityId,
        channel,
        ts: new Date(t).toISOString(),
        value: v,
        unit: unitFor(channel),
        quality: 'good',
        data_mode: 'SIMULATED',
        source_id: `sim://${entityId}/${channel}`,
        ingested_at: new Date(t).toISOString(),
      };
    },
    history(entityId, channel, fromMs, toMs, stepMs, agg = 'avg') {
      const rec = recorded.get(key(entityId, channel));
      const out: { ts: string; value: number }[] = [];
      const step = Math.max(stepMs, 1000);
      if (rec && rec.length) {
        for (let t = fromMs; t <= toMs; t += step) {
          const bucket = rec.filter((p) => Date.parse(p.ts) >= t && Date.parse(p.ts) < t + step).map((p) => Number(p.value));
          if (bucket.length) {
            const v = agg === 'min' ? Math.min(...bucket) : agg === 'max' ? Math.max(...bucket) : bucket.reduce((a, b) => a + b, 0) / bucket.length;
            out.push({ ts: new Date(t).toISOString(), value: +v.toFixed(3) });
          }
        }
        if (out.length) return out;
      }
      // Deterministic signal sampling with sub-sampling for min/max aggregates.
      for (let t = fromMs; t <= toMs; t += step) {
        if (agg === 'avg') {
          const v = channelValue(world, entityId, channel, t);
          if (v !== undefined) out.push({ ts: new Date(t).toISOString(), value: v });
        } else {
          const samples: number[] = [];
          for (let s = 0; s < 4; s++) {
            const v = channelValue(world, entityId, channel, t + (s * step) / 4);
            if (v !== undefined) samples.push(v);
          }
          if (samples.length) out.push({ ts: new Date(t).toISOString(), value: agg === 'min' ? Math.min(...samples) : Math.max(...samples) });
        }
      }
      return out;
    },
    record(p) {
      const k = key(p.entity_id, p.channel);
      const arr = recorded.get(k) ?? [];
      arr.push(p);
      if (arr.length > 10_000) arr.splice(0, arr.length - 10_000);
      recorded.set(k, arr);
    },
    recorded(entityId, channel) {
      return recorded.get(key(entityId, channel)) ?? [];
    },
  };
}
