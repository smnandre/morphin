import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { createHash } from 'node:crypto';
const bytes = await readFile('dist/morphin.js');
let sourceBytes = 0;
for (const name of await readdir('src'))
  if (name.endsWith('.mjs') || name.endsWith('.js'))
    sourceBytes += (await readFile('src/' + name)).length;
const result = {
  node: process.version,
  sourceBytes,
  moduleBytes: bytes.length,
  gzipBytes: gzipSync(bytes, { level: 9 }).length,
  brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
    .length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
await mkdir('artifacts', { recursive: true });
await writeFile('artifacts/size.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
