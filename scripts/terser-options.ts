// Options of the terser pass that follows esbuild, shared by the build and the size comparison.
import type { MinifyOptions } from 'terser';

export const terserOptions: MinifyOptions = {
  module: true,
  ecma: 2022,
  compress: { passes: 3, unsafe_arrows: true },
  mangle: { toplevel: true },
  format: { comments: false },
};
