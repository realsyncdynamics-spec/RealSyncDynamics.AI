import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = fileURLToPath(new URL('../../run-lhci-docker.sh', import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'lhci docker test '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'bin'));
  copyFileSync(source, join(root, 'run-lhci-docker.sh'));
  writeFileSync(join(root, 'bin/docker'), [
    '#!/bin/bash',
    'printf \'%s\\n\' "$1" >> "$MOCK_ROOT/calls"',
    'printf \'<%s>\\n\' "$@" >> "$MOCK_ROOT/arguments"',
    'if [[ "$1" == build ]]; then exit "${MOCK_BUILD_STATUS:-0}"; fi',
    'if [[ "$1" == run ]]; then exit "${MOCK_RUN_STATUS:-0}"; fi',
    'exit 0',
  ].join('\n'), { mode: 0o755 });
  return {
    root,
    run(args = [], extraEnv = {}) {
      const result = spawnSync('/bin/bash', [join(root, 'run-lhci-docker.sh'), ...args], {
        cwd: tmpdir(),
        env: { ...process.env, MOCK_ROOT: root, PATH: join(root, 'bin') + ':' + process.env.PATH, ...extraEnv },
        encoding: 'utf8', timeout: 10000,
      });
      assert.equal(result.error, undefined, result.error?.message);
      return result;
    },
  };
}

test('builds before running and binds reports correctly from a path with spaces', (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(f.root, 'calls'), 'utf8'), 'info\nbuild\nrun\n');
  const args = readFileSync(join(f.root, 'arguments'), 'utf8');
  assert.ok(args.includes('<type=bind,source=' + f.root + '/.lighthouseci,target=/app/.lighthouseci>'));
  assert.ok(args.includes('<--user>'));
  assert.ok(args.includes('<desktop>'));
});

test('does not measure a stale image after a failed build', (t) => {
  const f = fixture(t);
  assert.equal(f.run([], { MOCK_BUILD_STATUS: '12' }).status, 12);
  assert.equal(readFileSync(join(f.root, 'calls'), 'utf8'), 'info\nbuild\n');
});

test('returns the container failure code', (t) => {
  const f = fixture(t);
  assert.equal(f.run([], { MOCK_RUN_STATUS: '8' }).status, 8);
});

test('rejects unsupported arguments before using Docker', (t) => {
  const f = fixture(t);
  assert.equal(f.run(['unknown']).status, 2);
  assert.equal(existsSync(join(f.root, 'calls')), false);
});

test('all builds once and runs desktop before mobile', (t) => {
  const f = fixture(t);
  assert.equal(f.run(['all']).status, 0);
  assert.equal(readFileSync(join(f.root, 'calls'), 'utf8'), 'info\nbuild\nrun\nrun\n');
  const args = readFileSync(join(f.root, 'arguments'), 'utf8');
  assert.ok(args.indexOf('<desktop>') < args.indexOf('<mobile>'));
});

test('all stops after a failed desktop measurement', (t) => {
  const f = fixture(t);
  assert.equal(f.run(['all'], { MOCK_RUN_STATUS: '9' }).status, 9);
  assert.equal(readFileSync(join(f.root, 'calls'), 'utf8'), 'info\nbuild\nrun\n');
  assert.equal(readFileSync(join(f.root, 'arguments'), 'utf8').includes('<mobile>'), false);
});

test('mobile can run separately', (t) => {
  const f = fixture(t);
  assert.equal(f.run(['mobile']).status, 0);
  const args = readFileSync(join(f.root, 'arguments'), 'utf8');
  assert.ok(args.includes('<mobile>'));
  assert.equal(args.includes('<desktop>'), false);
});
