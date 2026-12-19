// Local Claude Code status line: no network, writes, or model calls.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const valid = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
function render(data) {
  const raw = data?.model?.display_name;
  const model = typeof raw === 'string'
    ? raw.replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 60) || 'unknown'
    : 'unknown';
  const p = data?.context_window?.used_percentage;
  const c = data?.cost?.total_cost_usd;
  const pct = valid(p) && p <= 100 ? p : null;
  const state = pct === null ? 'unavailable' : pct >= 90 ? 'stop new large tasks'
    : pct >= 80 ? 'handoff now' : pct >= 70 ? 'prepare handoff' : 'normal';
  return 'SYNC | ' + model + ' | Context ' + (pct === null ? '--' : pct.toFixed(1) + '%') + ' (' + state + ') | est. $' + (valid(c) ? c.toFixed(2) : '--');
}
function fromJson(input) {
  try { return render(JSON.parse(input)); } catch { return render(null); }
}
if (process.argv.includes('--self-test')) {
  const at = p => render({ context_window: { used_percentage: p } });
  assert.match(at(0), /0\.0% \(normal\)/);
  assert.match(at(69.9), /normal/);
  assert.match(at(70), /prepare handoff/);
  assert.match(at(80), /handoff now/);
  assert.match(at(90), /stop new large tasks/);
  for (const p of [null, -1, 101, '80', NaN]) assert.match(at(p), /unavailable/);
  assert.match(fromJson('invalid'), /unavailable/);
  assert.match(render({ cost: { total_cost_usd: 0 } }), /est\. \$0\.00/);
  assert.match(render({}), /est\. \$--/);
  assert.ok(!render({ model: { display_name: 'a\nb\x1b' } }).includes('\n'));
  console.log('SYNC statusline: all self-tests passed');
} else {
  console.log(fromJson(readFileSync(0, 'utf8')));
}
