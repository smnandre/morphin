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
// further (about 230 bytes less gzip than esbuild alone).
const bundled = await build({
  entryPoints: [join(root, 'src/morphin.ts')],
  outfile: join(dist, 'morphin.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  mangleProps: /^_/,
  write: false,
});
const result = await minify(bundled.outputFiles[0].text, terserOptions);
await writeFile(join(dist, 'morphin.js'), result.code + '\n');

// Public declarations come from the sources. Only the entry declaration is shipped: the public types
// live in src/morphin.ts.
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
  const text = await readFile(join(declarations, 'morphin.d.ts'), 'utf8');
  if (/\bfrom '/.test(text)) throw Error('dist/morphin.d.ts must not import other declarations');
  await writeFile(join(dist, 'morphin.d.ts'), text);
} finally {
  await rm(declarations, { recursive: true, force: true });
}

await writeFile(join(dist, 'package.json'), JSON.stringify({ type: 'module' }, null, 2) + '\n');
