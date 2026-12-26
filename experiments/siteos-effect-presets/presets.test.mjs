import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEffectPreset } from './presets.mjs';

function runChecks(resolve,assert) {
  assert('known preset',resolve('aurora').id==='aurora'&&resolve('aurora').background.startsWith('radial-gradient('));
  assert('all presets unique',new Set(['aurora','horizon','spotlight'].map(x=>resolve(x).background)).size===3);
  assert('unknown preset fallback',resolve('unknown').id==='none'&&resolve('unknown').background==='#0f172a');
  assert('injection string rejected',resolve('url(https://example.test/a)').id==='none');
  assert('prototype keys rejected',['__proto__','constructor','toString'].every(x=>resolve(x).id==='none'));
  assert('nonstring inputs rejected',[null,undefined,123,{},['aurora']].every(x=>resolve(x).id==='none'));
  assert('static only',['aurora','horizon','spotlight','unknown'].every(x=>resolve(x).motion==='none'&&resolve(x).foreground==='#ffffff'&&!/url\s*\(|@import|<|>|;/.test(resolve(x).background)));
  assert('determinism and isolation',JSON.stringify(resolve('horizon'))===JSON.stringify(resolve('horizon'))&&(()=>{const a=resolve('horizon');a.background='changed';return resolve('horizon').background!=='changed'})());
}

runChecks(resolveEffectPreset, (name, passed) => test(name, () => assert.equal(passed, true)));
