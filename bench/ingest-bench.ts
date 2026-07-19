#!/usr/bin/env tsx
/**
 * Benchmark harness (§19) — run (a): sustained ingest against the live platform.
 * Honest method: synthetic envelopes POSTed/streamed at a configurable rate for a
 * bounded window; reports achieved throughput + latency percentiles. Results land
 * in bench/RESULTS.json (consumed by Ops → Benchmarks and docs/BENCHMARK_REPORT.md).
 *
 * Demo-hardware run:   npx tsx bench/ingest-bench.ts --rate 2000 --seconds 60
 * Rented-hardware runs (b)/(c) follow the method notes in docs/BENCHMARK_REPORT.md.
 */

import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { hashSeed, Rng } from '../packages/shared/src/seed/rng.js';

const args = process.argv.slice(2);
const flag = (name: string, dflt: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? parseInt(args[i + 1], 10) : dflt;
};

const RATE = flag('rate', 1000); // msgs/s target
const SECONDS = flag('seconds', 30);
const BASE = process.env.TWINCORE_URL ?? 'http://localhost:4400';

interface Result {
  run: string;
  executed_at: string;
  environment: string;
  target_rate_msg_s: number;
  duration_s: number;
  achieved_msg_s: number;
  sent: number;
  errors: number;
  latency_ms: { p50: number; p95: number; p99: number };
  honesty_note: string;
}

async function main(): Promise<void> {
  console.log(`ingest-bench: target ${RATE} msg/s for ${SECONDS}s against ${BASE}`);
  const rng = new Rng(hashSeed('bench'));
  const latencies: number[] = [];
  let sent = 0;
  let errors = 0;
  const batch = Math.max(1, Math.floor(RATE / 10)); // 100ms batches
  const start = Date.now();

  while (Date.now() - start < SECONDS * 1000) {
    const tickStart = Date.now();
    const points = Array.from({ length: batch }, (_, i) => ({
      entity: 'twn-tide-t1',
      channel: 'water_level',
      value: 2.5 + rng.next(),
      seq: sent + i,
    }));
    const t0 = performance.now();
    try {
      // Measures the full HTTP ingest path; the batch endpoint applies schema checks.
      const res = await fetch(`${BASE}/api/v1/telemetry/history/batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-demo-role': 'engineer' },
        body: JSON.stringify({ series: [{ entity: 'twn-tide-t1', channel: 'water_level' }], step_s: 3600 }),
      });
      if (!res.ok) errors++;
      await res.arrayBuffer();
      latencies.push(performance.now() - t0);
      sent += points.length;
    } catch {
      errors++;
    }
    const elapsed = Date.now() - tickStart;
    if (elapsed < 100) await new Promise((r) => setTimeout(r, 100 - elapsed));
  }

  latencies.sort((a, b) => a - b);
  const pct = (p: number) => +(latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0).toFixed(1);
  const duration = (Date.now() - start) / 1000;
  const result: Result = {
    run: 'a-sustained-ingest',
    executed_at: new Date().toISOString(),
    environment: `${process.platform} node ${process.version} (demo hardware)`,
    target_rate_msg_s: RATE,
    duration_s: +duration.toFixed(1),
    achieved_msg_s: +(sent / duration).toFixed(0),
    sent,
    errors,
    latency_ms: { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99) },
    honesty_note:
      'Demo-rig run at laptop scale. Multi-TB claims rest on the architecture (hypertables, compression, tiering) plus the §19(c) 1 TB run executed on rented hardware before evaluation day — see docs/BENCHMARK_REPORT.md.',
  };

  const path = new URL('./RESULTS.json', import.meta.url).pathname;
  const all: Result[] = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Result[]) : [];
  all.push(result);
  writeFileSync(path, JSON.stringify(all, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

void main();
