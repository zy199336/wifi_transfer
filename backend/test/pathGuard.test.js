import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isPathUnderAllowedRoots, normalizeLocalReferencePath } from '../src/pathGuard.js';

test('allowed root check does not accept sibling prefixes', () => {
  const root = path.resolve(os.tmpdir(), 'LanTransferShared');
  const sibling = path.resolve(os.tmpdir(), 'LanTransferShared2', 'demo.zip');
  assert.equal(isPathUnderAllowedRoots(sibling, [root]), false);
});

test('allowed root check accepts files inside the whitelisted root', () => {
  const root = path.resolve(os.tmpdir(), 'LanTransferShared');
  const child = path.join(root, 'nested', 'demo.zip');
  assert.equal(isPathUnderAllowedRoots(child, [root]), true);
});

test('local_ref validation rejects relative paths', () => {
  assert.throws(
    () => normalizeLocalReferencePath('relative-file.zip', {
      LocalReferenceRoots: [os.tmpdir()],
      AllowUncLocalReferences: false
    }),
    /absolute/
  );
});

test('local_ref validation accepts an existing file under the whitelist', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-transfer-'));
  const file = path.join(dir, 'demo.txt');
  fs.writeFileSync(file, 'hello');
  const result = normalizeLocalReferencePath(file, {
    LocalReferenceRoots: [dir],
    AllowUncLocalReferences: false
  });
  assert.equal(result.fullPath, path.resolve(file));
  assert.equal(result.stat.isFile(), true);
});
