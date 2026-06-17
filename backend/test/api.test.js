import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createLanTransferServer } from '../src/app.js';
import { openDatabase } from '../src/db.js';

function makeConfig(root) {
  const localRoot = path.join(root, 'local');
  fs.mkdirSync(localRoot, { recursive: true });
  return {
    Server: { Port: 0, Host: '127.0.0.1', TrustProxyHeaders: true },
    Storage: {
      ManagedRoot: path.join(root, 'data', 'files'),
      TempRoot: path.join(root, 'data', 'temp'),
      LocalReferenceRoots: [localRoot],
      AllowUncLocalReferences: false,
      MaxUploadSizeMb: 64
    },
    DatabasePath: path.join(root, 'data', 'lan-transfer.sqlite')
  };
}

async function startFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-transfer-api-'));
  const config = makeConfig(root);
  const db = openDatabase(config);
  const { server } = createLanTransferServer({ db, config });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { root, config, db, server, baseUrl };
}

async function request(baseUrl, pathName, options = {}) {
  const response = await fetch(`${baseUrl}${pathName}`, options);
  const text = await response.text();
  let body = {};
  if (text) body = JSON.parse(text);
  return { response, body, cookie: response.headers.get('set-cookie') };
}

async function enter(baseUrl, displayName, remoteIp) {
  const headers = { 'Content-Type': 'application/json' };
  if (remoteIp) headers['X-Forwarded-For'] = remoteIp;
  const result = await request(baseUrl, '/api/auth/enter', {
    method: 'POST',
    headers,
    body: JSON.stringify({ displayName })
  });
  assert.equal(result.response.status, 200);
  return { cookie: result.cookie.split(';')[0], user: result.body.user };
}

async function directConversation(baseUrl, cookie, targetUserId) {
  const result = await request(baseUrl, `/api/conversations/direct/${targetUserId}`, {
    method: 'POST',
    headers: { Cookie: cookie }
  });
  assert.equal(result.response.status, 200);
  return result.body.conversation;
}

test('ordinary users cannot create local_ref messages', async (t) => {
  const fixture = await startFixture();
  t.after(() => fixture.server.close());
  const host = await enter(fixture.baseUrl, '主机');
  const device = await enter(fixture.baseUrl, '手机', '203.0.113.10');
  const conversation = await directConversation(fixture.baseUrl, device.cookie, host.user.id);
  const result = await request(fixture.baseUrl, `/api/conversations/${conversation.id}/messages/local-ref`, {
    method: 'POST',
    headers: { Cookie: device.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourcePath: path.join(fixture.config.Storage.LocalReferenceRoots[0], 'demo.txt') })
  });
  assert.equal(result.response.status, 403);
});

test('local_ref stores source_path and does not copy into managed storage', async (t) => {
  const fixture = await startFixture();
  t.after(() => fixture.server.close());
  const sourceFile = path.join(fixture.config.Storage.LocalReferenceRoots[0], 'demo.txt');
  fs.writeFileSync(sourceFile, 'local-ref-content');

  const host = await enter(fixture.baseUrl, '主机');
  const device = await enter(fixture.baseUrl, '手机', '203.0.113.11');
  const conversation = await directConversation(fixture.baseUrl, host.cookie, device.user.id);
  const result = await request(fixture.baseUrl, `/api/conversations/${conversation.id}/messages/local-ref`, {
    method: 'POST',
    headers: { Cookie: host.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourcePath: sourceFile })
  });

  assert.equal(result.response.status, 200);
  const row = fixture.db.prepare('SELECT * FROM attachments WHERE id = ?').get(result.body.message.attachment.id);
  assert.equal(row.storage_mode, 'local_ref');
  assert.equal(row.source_path, path.resolve(sourceFile));
  assert.equal(row.managed_path, null);
  assert.equal(fs.readdirSync(fixture.config.Storage.ManagedRoot, { recursive: true }).length, 0);
});

test('non-members cannot download attachments', async (t) => {
  const fixture = await startFixture();
  t.after(() => fixture.server.close());
  const sourceFile = path.join(fixture.config.Storage.LocalReferenceRoots[0], 'demo.txt');
  fs.writeFileSync(sourceFile, 'secret');

  const host = await enter(fixture.baseUrl, '主机');
  const device = await enter(fixture.baseUrl, '手机', '203.0.113.12');
  const outsider = await enter(fixture.baseUrl, '旁观者', '203.0.113.13');
  const conversation = await directConversation(fixture.baseUrl, host.cookie, device.user.id);
  const localRef = await request(fixture.baseUrl, `/api/conversations/${conversation.id}/messages/local-ref`, {
    method: 'POST',
    headers: { Cookie: host.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourcePath: sourceFile })
  });

  const download = await fetch(`${fixture.baseUrl}/api/attachments/${localRef.body.message.attachment.id}/download`, {
    headers: { Cookie: outsider.cookie }
  });
  assert.equal(download.status, 403);
});
