import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { assertOutputPath } from '../lib/output-path.ts';

const root = resolve('fictional-project');
test('output cannot overwrite the source root', () => {
  assert.throws(() => assertOutputPath(root, root), /separate.*source/);
});
test('output cannot enter a copied asset tree and trigger self-copy recursion', () => {
  for (const dir of ['dashboard','screenshots']) {
    for (const out of [join(root,dir),join(root,dir,'preview'),join(root,dir,'preview','more')]) {
      assert.throws(() => assertOutputPath(out,root), /separate.*assets/);
    }
  }
});
test('ordinary output and similarly named siblings remain allowed', () => {
  for (const out of [join(root,'out'),join(root,'dashboard-output'),join(root,'screenshots-backup'),resolve(root,'..','separate-output')]) {
    assert.doesNotThrow(() => assertOutputPath(out,root));
  }
});
test('Windows asset containment is case insensitive', {skip:process.platform !== 'win32'}, () => {
  assert.throws(() => assertOutputPath(join(root,'DaShBoArD','preview'),root), /separate.*assets/);
});
