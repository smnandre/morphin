import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { libraries } from './summary.ts';

const distributed = [
  ['morphin', 'Minified ESM', 'dist/morphin.js'],
  ['morphdom', 'ESM', 'node_modules/morphdom/dist/morphdom-esm.js'],
  ['morphdom', 'CommonJS', 'node_modules/morphdom/dist/morphdom.js'],
  ['idiomorph', 'ESM', 'node_modules/idiomorph/dist/idiomorph.esm.js'],
  ['idiomorph', 'Classic script', 'node_modules/idiomorph/dist/idiomorph.js'],
] as const;

type Library = (typeof distributed)[number][0];

export type BundleSizes = Awaited<ReturnType<typeof measureBundleSizes>>;
type SizeCell = { file: string; bytes: number; gzipBytes?: number };

export function bundleSizeRows(sizes: BundleSizes = []) {
  const rows = [
    {
      label: 'Raw library (unminified)',
      matches: (variant: string) =>
        ['CommonJS', 'Classic script', 'Script classique'].includes(variant),
      metric: 'bytes',
    },
    {
      label: 'Unminified ESM module',
      matches: (variant: string) => variant === 'ESM',
      metric: 'bytes',
    },
    {
      label: 'Minified ESM module',
      matches: (variant: string) => ['Minified ESM', 'ESM minifié'].includes(variant),
      metric: 'bytes',
    },
    {
      label: 'Minified ESM module (gzip)',
      matches: (variant: string) => ['Minified ESM', 'ESM minifié'].includes(variant),
      metric: 'gzipBytes',
    },
  ] as const;
  const result: { label: string; cells: (SizeCell | null)[] }[] = rows.map(
    ({ label, matches, metric }) => ({
      label,
      cells: libraries.map((library) => {
        const size = sizes.find(
          (row) => row.library === library && row.variant && matches(row.variant),
        );
        return size ? { file: size.file, bytes: size[metric] } : null;
      }),
    }),
  );
  const ux = sizes.find((row) => row.library === 'morphin' && row.variant?.includes('Symfony UX'));
  if (ux) result.push({ label: 'Symfony UX ESM build', cells: [ux, null, null] });
  return sizes.some((size) => typeof size.file === 'string') ? result : [];
}

export async function measureBundleSize(library: Library, variant: string, file: string) {
  const bytes = await readFile(file);
  return {
    library,
    variant,
    file: basename(file),
    bytes: bytes.length,
    gzipBytes: execFileSync('gzip', ['-c', file]).length,
  };
}

export async function measureBundleSizes(idiomorphDir?: string) {
  return Promise.all(
    distributed.map(([library, variant, path]) => {
      const file =
        library === 'idiomorph' && idiomorphDir
          ? join(idiomorphDir, 'dist', basename(path))
          : fileURLToPath(new URL('../' + path, import.meta.url));
      return measureBundleSize(library, variant, file);
    }),
  );
}
