import { readFile } from 'node:fs/promises';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (pkg.private !== true) throw Error('The package must remain private');
if (Object.keys(pkg.dependencies || {}).length)
  throw Error('The module must have no runtime package dependencies');
const api = await import('../dist/morphin.js');
if (Object.keys(api).join() !== 'morph') throw Error('Expected only the named morph export');
console.log('Verified private package, no runtime dependencies and one runtime export.');
