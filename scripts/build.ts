import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { minify } from 'terser';
import { fileURLToPath } from 'node:url';
import { terserOptions } from './terser-options.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

// esbuild strips types, bundles, minifies and mangles private `_` properties; terser then compresses
// further (about 230 bytes less gzip than esbuild alone), keeping the source map chained to the sources.
const bundled = await build({
  entryPoints: [join(root, 'src/morphin.ts')],
  outfile: join(dist, 'morphin.js'),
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
await writeFile(join(dist, 'morphin.js'), result.code + '\n');
await writeFile(join(dist, 'morphin.js.map'), result.map);

// Public declarations come from the sources. Only the entry and the public types are shipped; their
// relative imports point to the shipped .d.ts files through .js specifiers.
const declarations = await mkdtemp(join(tmpdir(), 'morphin-types-'));
try {
  execFileSync(
    process.execPath,
    [
      join(root, 'node_modules/typescript/bin/tsc'),
      '-p',
      join(root, 'tsconfig.json'),
      '--noEmit',
      'false',
      '--declaration',
      '--emitDeclarationOnly',
      '--outDir',
      declarations,
    ],
    { stdio: 'inherit' },
  );
  for (const name of ['morphin.d.ts', 'types.d.ts']) {
    const text = await readFile(join(declarations, name), 'utf8');
    await writeFile(join(dist, name), text.replace(/from '\.\/(\w+)\.ts'/g, "from './$1.js'"));
  }
} finally {
  await rm(declarations, { recursive: true, force: true });
}

await writeFile(join(dist, 'package.json'), JSON.stringify({ type: 'module' }, null, 2) + '\n');
