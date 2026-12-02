import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { minify } from 'terser';
import { fileURLToPath } from 'node:url';
import { terserOptions } from './terser-options.mjs';

const src = new URL('../src/', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
// esbuild bundles, minifies and mangles private `_` properties; terser then compresses further
// (about 230 bytes less gzip than esbuild alone), keeping the source map chained to the sources.
const bundled = await build({
  entryPoints: [fileURLToPath(new URL('index.js', src))],
  outfile: fileURLToPath(new URL('morphin.js', dist)),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  mangleProps: /^_/,
  sourcemap: 'external',
  write: false,
});
const code = bundled.outputFiles.find((file) => file.path.endsWith('.js')).text;
const map = bundled.outputFiles.find((file) => file.path.endsWith('.map')).text;
const result = await minify(
  { 'morphin.js': code },
  {
    ...terserOptions,
    sourceMap: { content: map, url: 'morphin.js.map', filename: 'morphin.js' },
  },
);
await writeFile(new URL('morphin.js', dist), result.code + '\n');
await writeFile(new URL('morphin.js.map', dist), result.map);
for (const [from, to] of [
  ['index.d.ts', 'morphin.d.ts'],
  ['api.d.ts', 'api.d.ts'],
]) {
  await cp(new URL(from, src), new URL(to, dist));
}
await writeFile(new URL('package.json', dist), JSON.stringify({ type: 'module' }, null, 2) + '\n');
