// Builds release/fakecrime-mcp: the server bundled into one file, with the extension beside it,
// so that the folder runs with Node alone and needs no npm install.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}release/fakecrime-mcp/`;
const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));

rmSync(`${root}release`, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [`${root}src/cli.ts`],
  outfile: `${out}dist/cli.js`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Dependencies written as CommonJS call require, which an ES module does not have.
  banner: {
    js: "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);",
  },
  // Optional speedups of ws, which it does without when they are missing.
  external: ['bufferutil', 'utf-8-validate'],
  legalComments: 'none',
  logLevel: 'warning',
});

cpSync(`${root}extension`, `${out}extension`, { recursive: true });
for (const file of ['README.md', 'LICENSE']) cpSync(`${root}${file}`, `${out}${file}`);

// The server reads its version from here, and the type makes Node load dist/cli.js as a module.
const { name, version, description, license, homepage, engines } = pkg;
const manifest = { name, version, description, license, homepage, type: 'module', engines };
writeFileSync(`${out}package.json`, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Built ${out} (version ${version})`);
