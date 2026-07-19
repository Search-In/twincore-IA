/**
 * Bundle the platform app for the Vercel serverless function (api/index.mjs).
 * The workspaces publish TypeScript source (`main: src/index.ts`), which tsx
 * resolves at runtime in demo-lite; Vercel's function runtime cannot, so this
 * pre-bundles everything into one ESM file the committed handler imports.
 * Runs as part of the Vercel buildCommand (see vercel.json).
 */

import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'api/_bundle/platform.mjs');
mkdirSync(dirname(outfile), { recursive: true });

await build({
  entryPoints: [join(root, 'services/demo-host/src/app.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: false,
  logLevel: 'info',
  // CJS deps (fastify et al.) call require() for node builtins; give the ESM
  // bundle a real require. Optional ws native peers stay external (try/catch'd).
  banner: { js: "import { createRequire as __twcCreateRequire } from 'node:module'; const require = __twcCreateRequire(import.meta.url);" },
  external: ['bufferutil', 'utf-8-validate'],
});

console.log(`bundled → ${outfile}`);
