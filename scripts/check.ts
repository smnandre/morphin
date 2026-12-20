import { access, readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const packageJSON = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
if (packageJSON.type !== 'module' || packageJSON.exports['.']?.require)
  throw Error('Expected an ESM-only package.');
const files = await readdir(new URL('../dist/', import.meta.url));
if (files.some((name) => name.endsWith('.map'))) throw Error('Unexpected source map in dist.');
for (const file of files.filter((name) => name.endsWith('.js'))) {
  const code = await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8');
  if (code.includes('sourceMappingURL=')) throw Error(`Unexpected source map reference in ${file}.`);
  const result = spawnSync(
    process.execPath,
    ['--check', fileURLToPath(new URL(`../dist/${file}`, import.meta.url))],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
for (const target of Object.values(packageJSON.exports) as { import: string; types: string }[]) {
  await access(new URL(`../${target.import}`, import.meta.url));
  await access(new URL(`../${target.types}`, import.meta.url));
}
