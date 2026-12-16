import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = fileURLToPath(new URL('./run-container.sh', import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'lhci-runner-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts/lighthouse'), { recursive: true });
  mkdirSync(join(root, 'bin'));
  copyFileSync(source, join(root, 'scripts/lighthouse/run-container.sh'));
  writeFileSync(join(root, 'lighthouserc.json'), '{}');
  writeFileSync(join(root, 'lighthouserc-mobile.json'), '{}');
  const executable = (name, body) => writeFileSync(join(root, 'bin', name), '#!/bin/bash\n' + body + '\n', { mode: 0o755 });
  executable('node', [
    'printf \'%s\\n\' "$PWD" "$@" > "$MOCK_ROOT/preview-arguments"',
    'echo $$ > "$MOCK_ROOT/server.pid"',
    'if [[ "${MOCK_SERVER_FAIL:-0}" == 1 ]]; then exit 23; fi',
    'exec /bin/sleep 120',
  ].join('\n'));
  executable('curl', [
    'for ((i=0; i<100; i++)); do',
    '  [[ -f "$MOCK_ROOT/server.pid" ]] && break',
    '  /bin/sleep 0.01',
    'done',
    '[[ "${MOCK_READY:-1}" == 1 ]]',
  ].join('\n'));
  executable('sleep', '/bin/sleep 0.01');
  executable('lhci', [
    'printf \'%s\\n\' "$@" > "$MOCK_ROOT/arguments"',
    'mkdir -p .lighthouseci',
    'echo \'{"raw":true}\' > .lighthouseci/lhr-test.json',
    'for arg in "$@"; do',
    '  if [[ "$arg" == --upload.outputDir=* ]]; then',
    '    echo \'<html>report</html>\' > "${arg#--upload.outputDir=}/test.report.html"',
    '  fi',
    'done',
    'exit "${MOCK_LHCI_STATUS:-0}"',
  ].join('\n'));
  return {
    root,
    run(args = [], extraEnv = {}) {
      const result = spawnSync('/bin/bash', [join(root, 'scripts/lighthouse/run-container.sh'), ...args], {
        env: { ...process.env, MOCK_ROOT: root, PATH: join(root, 'bin') + ':' + process.env.PATH, ...extraEnv },
        encoding: 'utf8', timeout: 10000,
      });
      assert.equal(result.error, undefined, result.error?.message);
      if (existsSync(join(root, 'server.pid'))) {
        const pid = Number(readFileSync(join(root, 'server.pid'), 'utf8'));
        assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'preview process must be stopped');
      }
      return result;
    },
  };
}

test('exports reports locally, preserves older runs and stops preview', (t) => {
  const f = fixture(t);
  const old = join(f.root, '.lighthouseci/desktop/previous');
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, 'keep.json'), 'previous');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(old, 'keep.json'), 'utf8'), 'previous');
  const reportDir = result.stdout.match(/Reports: (.+)/)[1];
  assert.ok(existsSync(join(reportDir, 'raw/lhr-test.json')));
  assert.ok(existsSync(join(reportDir, 'test.report.html')));
  const args = readFileSync(join(f.root, 'arguments'), 'utf8');
  assert.ok(args.includes('--config=' + f.root + '/lighthouserc.json'));
  assert.ok(args.includes('--upload.target=filesystem'));
  assert.ok(args.includes('--failOnUploadFailure=true'));
  const previewArgs = readFileSync(join(f.root, 'preview-arguments'), 'utf8').trim().split('\n');
  assert.notEqual(previewArgs[0], f.root, 'preview must not load the source Vite config');
  assert.ok(previewArgs.includes('--outDir'));
  assert.ok(previewArgs.includes(join(f.root, 'dist')));
});

test('keeps failure exit code and raw reports when LHCI fails', (t) => {
  const f = fixture(t);
  const result = f.run([], { MOCK_LHCI_STATUS: '7' });
  assert.equal(result.status, 7);
  const reportDir = result.stdout.match(/Reports: (.+)/)[1];
  assert.ok(existsSync(join(reportDir, 'raw/lhr-test.json')));
});

test('does not measure when preview exits early', (t) => {
  const f = fixture(t);
  const result = f.run([], { MOCK_SERVER_FAIL: '1', MOCK_READY: '0' });
  assert.equal(result.status, 1);
  assert.equal(existsSync(join(f.root, 'arguments')), false);
});

test('does not measure when preview never becomes ready', (t) => {
  const f = fixture(t);
  const result = f.run([], { MOCK_READY: '0' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /nicht bereit/);
  assert.equal(existsSync(join(f.root, 'arguments')), false);
});

test('rejects unknown profiles before starting preview', (t) => {
  const f = fixture(t);
  assert.equal(f.run(['unknown']).status, 2);
  assert.equal(existsSync(join(f.root, 'server.pid')), false);
});

test('mobile uses its own configuration and report directory', (t) => {
  const f = fixture(t);
  const result = f.run(['mobile']);
  assert.equal(result.status, 0, result.stderr);
  const args = readFileSync(join(f.root, 'arguments'), 'utf8');
  assert.ok(args.includes('--config=' + f.root + '/lighthouserc-mobile.json'));
  assert.match(result.stdout, /\.lighthouseci\/mobile\/run-/);
  assert.equal(existsSync(join(f.root, '.lighthouseci/desktop')), false);
});
