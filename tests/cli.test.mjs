import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const root = resolve(import.meta.dirname, '..');
const input = process.env.LAUNCH_LENS_SNAPSHOT || resolve(root, 'token-radar-01-kit/input/snapshot.json');
const run = (...args) => spawnSync(process.execPath, [join(root, 'main.ts'), ...args], { cwd: root, encoding: 'utf8' });

test('help describes the sealed input and preview without creating output', () => {
  const r = run('--help');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /--input/);
  assert.match(r.stdout, /--preview/);
});
test('unknown options fail clearly instead of silently changing a run', () => {
  const r = run('--bogus');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option/);
});
test('missing input fails with actionable context', () => {
  const r = run('--input', 'missing-snapshot.json');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /snapshot.*--input/);
});
test('a missing option value is never interpreted as another option', () => {
  const r = run('--input', '--preview');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--input needs a path/);
});
test('a real sealed snapshot produces identical preview bytes on two runs', { skip: !existsSync(input) }, () => {
  const outputs = [mkdtempSync(join(tmpdir(), 'launch-lens-a-')), mkdtempSync(join(tmpdir(), 'launch-lens-b-'))];
  for (const out of outputs) {
    const r = run('--input', input, '--output', out, '--preview');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /PREVIEW/);
    const board = JSON.parse(readFileSync(join(out, 'board.json')));
    assert.ok(board.rows.length >= 100);
    assert.ok(readFileSync(join(out, 'dashboard/index.html'), 'utf8').includes('../data.js'));
  }
  function hashes(dir, prefix = '') {
    return readdirSync(dir).sort().flatMap(name => {
      const p = join(dir, name), rel = prefix + name;
      return statSync(p).isDirectory() ? hashes(p, rel + '/') : [[rel, createHash('sha256').update(readFileSync(p)).digest('hex')]];
    });
  }
  assert.deepEqual(hashes(outputs[0]), hashes(outputs[1]));
});
