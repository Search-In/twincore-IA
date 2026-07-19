#!/usr/bin/env tsx
/**
 * twinctl — TwinCore CLI (§5.2 FR-REG-002 exporters, §FR-OPS-004 demo-check).
 * Usage:
 *   twinctl demo-check                       readiness table (green/red)
 *   twinctl types export --format dtdl|twinmaker [--type port.QuayCrane]
 *   twinctl entities export --format geojson|csv
 *   twinctl backup | twinctl restore-drill
 */

const BASE = process.env.TWINCORE_URL ?? 'http://localhost:4400';
const HDRS = { 'x-demo-role': 'platform-admin', 'content-type': 'application/json' };

const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;

async function get(path: string): Promise<{ ok: boolean; status: number; body?: unknown; ms: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}${path}`, { headers: HDRS });
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = await res.text().catch(() => undefined);
    }
    return { ok: res.ok, status: res.status, body, ms: Date.now() - t0 };
  } catch {
    return { ok: false, status: 0, ms: Date.now() - t0 };
  }
}

async function demoCheck(): Promise<void> {
  console.log(`\nIA TwinCore demo-check — ${BASE}\n`);
  const checks: [string, string, ((b: unknown) => boolean)?][] = [
    ['Platform info', '/api/v1/platform/info'],
    ['Readiness', '/readyz'],
    ['Metrics', '/metrics'],
    ['DATA_MODE banner source', '/api/v1/data-mode'],
    ['Entities (twin registry)', '/api/v1/entities?limit=1', (b) => (b as { total: number }).total > 150],
    ['Twin card (QC-05)', '/api/v1/entities/twn-qc-05/card'],
    ['Telemetry latest (tide)', '/api/v1/telemetry/latest?entity=twn-tide-t1&channel=water_level'],
    ['Layer registry', '/api/v1/layers', (b) => (b as { total: number }).total >= 10],
    ['Port calls', '/api/v1/port-calls'],
    ['Scenes', '/api/v1/scenes'],
    ['Connector instances', '/api/v1/connectors'],
    ['Alerts service', '/api/v1/alerts?limit=1'],
    ['Scenario types', '/api/v1/sim/scenario-types'],
    ['Assumptions register', '/api/v1/sim/assumptions'],
    ['Audit ledger', '/api/v1/audit?limit=1'],
    ['Audit chain verify', '/api/v1/audit/verify', (b) => (b as { ok: boolean }).ok === true],
    ['Standards matrix', '/api/v1/standards'],
    ['SBOM', '/api/v1/sbom'],
    ['OpenAPI spec', '/api/v1/openapi.json'],
    ['NGSI-LD compat', '/ngsi-ld/v1/entities?type=port.Berth&options=keyValues&limit=1'],
    ['Documents (DMS)', '/api/v1/dms/documents'],
    ['NGP register', '/api/v1/fuse/ngp'],
    ['Broker console', '/api/v1/brokers/topics'],
    ['Clock', '/api/v1/clock'],
  ];
  let pass = 0;
  for (const [name, path, validate] of checks) {
    const r = await get(path);
    const extra = validate && r.ok ? validate(r.body) : undefined;
    const ok = r.ok && extra !== false;
    if (ok) pass++;
    console.log(`  ${ok ? green('PASS') : red('FAIL')}  ${name.padEnd(28)} ${path}  (${r.status || 'unreachable'}, ${r.ms} ms)`);
  }
  console.log(`\n  ${pass}/${checks.length} checks green${pass === checks.length ? ' — demo-ready.' : ' — investigate failures before the demo.'}\n`);
  process.exit(pass === checks.length ? 0 : 1);
}

async function typesExport(format: string, typeId?: string): Promise<void> {
  const types = typeId
    ? [typeId]
    : ((await get('/api/v1/types')).body as { type_id: string }[]).map((t) => t.type_id);
  const out: Record<string, unknown> = {};
  for (const t of types) {
    const r = await get(`/api/v1/types/${t}/export?format=${format}`);
    if (r.ok) out[t] = r.body;
  }
  console.log(JSON.stringify(out, null, 2));
}

async function main(): Promise<void> {
  const [cmd, sub, ...rest] = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  if (cmd === 'demo-check') return demoCheck();
  if (cmd === 'types' && sub === 'export') return typesExport(flag('format') ?? 'dtdl', flag('type'));
  if (cmd === 'entities' && sub === 'export') {
    const r = await get(`/api/v1/export/entities?format=${flag('format') ?? 'geojson'}`);
    console.log(JSON.stringify(r.body, null, 2));
    return;
  }
  if (cmd === 'backup' || cmd === 'restore-drill') {
    const res = await fetch(`${BASE}/api/v1/ops/${cmd === 'backup' ? 'backup' : 'restore-drill'}`, { method: 'POST', headers: HDRS });
    console.log(JSON.stringify(await res.json(), null, 2));
    return;
  }
  console.log('twinctl — commands: demo-check | types export --format dtdl|twinmaker [--type id] | entities export --format geojson|csv | backup | restore-drill');
}

void main();
