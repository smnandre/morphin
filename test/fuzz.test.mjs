import {after,it} from 'node:test';
import {JSDOM} from 'jsdom';
import {morph as engine} from '../src/morphin.mjs';
import {check,checkFocus,checkSkippedRegions,checkKeeps,checkVetoes,customKey,hooks,rebuild} from './fuzz.mjs';

const morph = process.env.MORPHIN_CONSUME_INPUT === '1'
    ? (current, input, options) => engine(current, input, { ...options, consumeInput: true })
    : engine;

// Random differential tests (see fuzz.mjs). MORPHIN_FUZZ_RUNS raises the number of seeds.
const window=new JSDOM('<!doctype html><body></body>').window,env={document:window.document,morph};
after(()=>window.close());
const runs=Number(process.env.MORPHIN_FUZZ_RUNS||400);
for(const mode of ['contentOnly','morph'])for(const options of [undefined,hooks,customKey,rebuild])
    it(`matches random targets: ${mode}${options?{hooks:' with hooks',customKey:' with a custom key',rebuild:' with replaceContent'}[options.name]:''} (${runs} seeds)`,()=>{
        for(let seed=1;seed<=runs;seed++)check(env,seed,mode,options?.(),['string','fragment','nodes'][seed%3]);
    });
for(const mode of ['contentOnly','morph'])for(const skip of [false,true])
    it(`leaves vetoed elements as they are and keeps skipped content whole${skip?' with skip':''}: ${mode} (${runs} seeds)`,()=>{
        for(let seed=1;seed<=runs;seed++)checkVetoes(env,seed,mode,['string','fragment','nodes'][seed%3],skip);
    });
for(const mode of ['contentOnly','morph'])
    it(`keeps missing elements with keepMissing: ${mode} (${runs} seeds)`,()=>{
        for(let seed=1;seed<=runs;seed++)checkKeeps(env,seed,mode,['string','fragment','nodes'][seed%3]);
    });
for(const mode of ['contentOnly','morph'])
    it(`leaves ignored regions to the client: ${mode} (${runs} seeds)`,()=>{
        for(let seed=1;seed<=runs;seed++)checkSkippedRegions(env,seed,mode,['string','fragment','nodes'][seed%3]);
    });
for(const mode of ['contentOnly','morph'])
    it(`keeps focus and typed values: ${mode} (${runs} seeds)`,()=>{
        for(let seed=1;seed<=runs;seed++)checkFocus(env,seed,mode,['string','fragment','nodes'][seed%3]);
    });
