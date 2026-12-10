// Options of the Terser pass that follows esbuild in the default Morphin build.
import type { MinifyOptions } from 'terser';

export const terserOptions: MinifyOptions = {
  module: true,
  ecma: 2022,
  compress: { passes: 3, unsafe_arrows: true },
  mangle: { toplevel: true },
  format: { comments: false },
};
