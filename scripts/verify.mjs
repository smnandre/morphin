import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const { sourceSha256 } = JSON.parse(await readFile('docs/provenance.json', 'utf8'));
for (const [file, expected] of Object.entries(sourceSha256)) {
  const actual = createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
  if (actual !== expected) throw Error('Source snapshot differs: ' + file);
}
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (Object.keys(pkg.dependencies || {}).length)
  throw Error('The module must have no runtime package dependencies');
const api = await import('../dist/morphin.js');
if (Object.keys(api).join() !== 'morph') throw Error('Expected only the named morph export');
console.log('Verified unchanged engine, no runtime dependencies and one runtime export.');
