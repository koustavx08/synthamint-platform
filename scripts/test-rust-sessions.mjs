// Start the compiled API twice against an isolated database. No RPC calls.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const url = process.env.SYNTHA_TEST_DATABASE_URL;
if (!url) throw new Error('SYNTHA_TEST_DATABASE_URL must point at a disposable database');
const env = {
  ...process.env,
  SYNTHA_COLLAB_DATABASE_URL: url,
  SYNTHA_COLLAB_AUDIENCE: 'test.synthamint.local',
  SYNTHA_COLLAB_PREVIEW: 'true',
  SYNTHA_BIND: '127.0.0.1:0',
};
function binary(name) {
  return join(process.env.CARGO_TARGET_DIR || 'target', 'debug',
    process.platform === 'win32' ? name + '.exe' : name);
}
execFileSync(binary('migrate-collaboration'), [], { env, stdio: 'inherit' });

let api;
async function start() {
  api = spawn(binary('synthamint-api'), [], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('API startup timeout')), 10000).unref();
    api.once('error', reject);
    api.once('exit', code => reject(new Error('API exited with code ' + code)));
    let log = '';
    api.stdout.on('data', data => {
      log += data;
      const match = /address=(127\.0\.0\.1:\d+)\s/.exec(log);
      if (match) resolve('http://' + match[1] + '/api/v1/collaboration');
    });
  });
}
async function stop() {
  if (!api || api.exitCode !== null || api.signalCode !== null) return;
  const stopped = once(api, 'exit');
  api.kill();
  await stopped;
}

let origin;
async function call(path, { body, token, status = 200 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const response = await fetch(origin + path, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, status, path);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (status === 200) return response.json();
}

async function participant(joinId) {
  const account = privateKeyToAccount(generatePrivateKey());
  const { id, message } = await call('/challenges', {body: {wallet: account.address, joinId}});
  const body = { challengeId: id, signature: await account.signMessage({message}) };
  const grant = await call('/sessions', {body});
  await call('/sessions', {body, status: 401});
  return grant;
}

try {
  origin = await start();
  const host = await participant();
  const guest = await participant(host.session.id);
  assert.equal(host.role, 'host');
  assert.equal(guest.role, 'guest');
  const path = '/sessions/' + host.session.id;
  await call(path, {status: 401});
  const stream = new WebSocket(origin.replace(/^http/, 'ws') + path + '/stream');
  try {
    const signal = AbortSignal.timeout(5000);
    await once(stream, 'open', {signal});
    const rejected = once(stream, 'message', {signal});
    stream.send(JSON.stringify({token: crypto.randomUUID()}));
    const [frame] = await rejected;
    assert.deepEqual(JSON.parse(frame.data), {error: 'unauthorized'});
  } finally {
    stream.close();
  }
  const token = guest.token;
  const body = {revision: 1, action: {type: 'prompt', prompt: 'midnight sky'}};
  await call(path + '/actions', {
    token, body: {...body, action: {...body.action, isHost: true}}, status: 422,
  });
  const saved = await call(path + '/actions', {token, body});
  await call(path + '/actions', {token, body, status: 409});
  assert.equal(saved.guestPrompt, 'midnight sky');
  assert.equal(saved.hostPrompt, '');
  assert.equal(saved.revision, 2);
  await stop();
  origin = await start();
  const resumed = await call(path, {token: host.token});
  assert.deepEqual(resumed, {role: 'host', session: saved});
  assert.equal((await call(path, {token})).role, 'guest');
  const actions = path + '/actions';
  const ready = await call(actions, {
    token: host.token, body: {revision: saved.revision, action:{type:'prompt', prompt:'stars'}},
  });
  const results = await Promise.all([host.token, guest.token].map(token =>
    fetch(origin + actions, {
      method:'POST',
      headers: {'content-type':'application/json', authorization:'Bearer ' + token},
      body:JSON.stringify({revision:ready.revision,action:{type:'generate'}}),
      signal: AbortSignal.timeout(5000),
    })));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const generated = await results.find(r=>r.ok).json();
  assert.equal(generated.status, 'approving');
  assert.ok(generated.imageId);
  assert.equal(generated.isPreview, true);
  assert.equal(generated.revision,ready.revision+1);
  console.log('Viem authentication, replay, roles, stale writes, API restart, stream authorization and single preview passed');
} finally {
  await stop();
}
