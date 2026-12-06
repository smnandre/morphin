import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph as source } from '../src/morphin.mjs';
import { morph as dist } from '@smnandre/morphin';
import { contracts } from './contracts.mjs';

for (const [variant, morph] of Object.entries({ source, dist })) {
  for (const { name, run } of contracts) {
    it(`${variant}: ${name}`, () => {
      const window = new JSDOM('<!doctype html><body>').window;
      try {
        run({ document: window.document, morph });
      } finally {
        window.close();
      }
    });
  }
}
