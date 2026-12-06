import { readFile } from 'node:fs/promises';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (pkg.private !== true) throw Error('The package must remain private');
if (Object.keys(pkg.dependencies || {}).length)
  throw Error('The module must have no runtime package dependencies');
for (const [source, built] of [
  ['src/api.d.ts', 'dist/api.d.ts'],
  ['src/index.d.ts', 'dist/morphin.d.ts'],
]) {
  if (!(await readFile(source)).equals(await readFile(built))) {
    throw Error('Rebuild stale declarations: ' + built);
  }
}
const api = await import('../dist/morphin.js');
if (Object.keys(api).join() !== 'morph') throw Error('Expected only the named morph export');
console.log(
  'Verified private package, declarations, no runtime dependencies and one runtime export.',
);
