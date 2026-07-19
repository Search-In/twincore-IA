#!/usr/bin/env node
/**
 * Golden-path screenshot sweep (integration verification aid).
 * Boots against a running platform (default :4400, built SPA) and captures every
 * major surface to out/screens/. Used to eyeball design consistency across slices.
 *   node tools/golden-path-screens.mjs [baseUrl] [outDir]
 */

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
import { homedir } from 'node:os';

const BASE = process.argv[2] ?? 'http://localhost:4400';
const OUT = process.argv[3] ?? 'out/screens';

const ROUTES = [
  ['01-overview', '/'],
  ['02-map', '/map'],
  ['03-scenes', '/scenes'],
  ['03b-scene-viewer', '/scenes/view/scene-port-overview'],
  ['03c-scene-berth4', '/scenes/view/scene-berth4'],
  ['04-dashboards', '/dashboards'],
  ['04b-dash-port', '/dashboards/dash-port-overview'],
  ['05-port-calls', '/port-calls'],
  ['06-alerts', '/alerts'],
  ['07-entities', '/registry/entities'],
  ['08-types', '/registry/types'],
  ['09-graph', '/graph?root=twn-berth-b4'],
  ['10-connectors', '/connectors'],
  ['10b-wizard', '/connectors/wizard'],
  ['11-brokers', '/brokers'],
  ['12-dms', '/dms'],
  ['13-layers', '/fuse/layers'],
  ['14-models', '/fuse/models'],
  ['15-fusion', '/fuse/inspector'],
  ['16-ngp', '/fuse/ngp'],
  ['17-simulate', '/simulate'],
  ['18-runs', '/simulate/runs'],
  ['19-assumptions', '/simulate/assumptions'],
  ['20-workflows', '/workflows'],
  ['21-portal', '/portal'],
  ['22-keys', '/portal/keys'],
  ['23-owasp', '/portal/owasp'],
  ['24-rbac', '/shield/rbac'],
  ['25-dpdp', '/shield/dpdp'],
  ['26-zones', '/shield/zones'],
  ['27-audit', '/shield/audit'],
  ['28-siem', '/shield/siem'],
  ['29-health', '/ops/health'],
  ['30-resilience', '/ops/resilience'],
  ['31-backup', '/ops/backup'],
  ['32-storage', '/ops/storage'],
  ['33-bench', '/ops/bench'],
  ['34-templates', '/admin/templates'],
  ['35-wizard-ws', '/admin/templates/new'],
  ['36-theming', '/admin/theming'],
  ['37-standards', '/admin/standards'],
  ['38-export', '/admin/export'],
  ['39-credits', '/admin/credits'],
];

function chromiumPath() {
  const base = `${homedir()}/Library/Caches/ms-playwright`;
  const dir = execSync(`ls ${base} | grep '^chromium-' | sort -r | head -1`).toString().trim();
  const mac = execSync(`ls ${base}/${dir} | grep chrome-mac | head -1`).toString().trim();
  const app = execSync(`ls "${base}/${dir}/${mac}" | grep '\\.app$' | head -1`).toString().trim();
  const bin = execSync(`ls "${base}/${dir}/${mac}/${app}/Contents/MacOS" | head -1`).toString().trim();
  return `${base}/${dir}/${mac}/${app}/Contents/MacOS/${bin}`;
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const failures = [];
for (const [name, route] of ROUTES) {
  try {
    await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 20000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    const errors = await page.evaluate(() => document.body.innerText.match(/Module surface provisioning|Unexpected Application Error|is not a function/)?.[0] ?? null);
    console.log(`${errors ? 'WARN' : ' ok '} ${name} ${route}${errors ? `  <-- ${errors}` : ''}`);
    if (errors) failures.push([name, errors]);
  } catch (e) {
    console.log(`FAIL ${name} ${route}  ${e.message.split('\n')[0]}`);
    failures.push([name, e.message.split('\n')[0]]);
  }
}
await browser.close();
console.log(`\n${ROUTES.length - failures.length}/${ROUTES.length} surfaces clean; screenshots in ${OUT}`);
process.exit(0);
