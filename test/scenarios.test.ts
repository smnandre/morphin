import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph as source } from '../src/morphin.ts';
import { morph as dist } from '@smnandre/morphin';
import { scenarios } from './scenarios.ts';

for (const [variant, morph] of Object.entries({ source, dist })) {
  for (const { name, run } of scenarios) {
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
