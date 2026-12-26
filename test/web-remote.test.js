'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createKiosk, listen } = require('./helpers/kiosk');
const { startRemote } = require('../web/remote');
const { demoKiosk } = require('../web/demo');
const { pinnedKiosk } = require('../web/kiosk');

function tab(base) {
  let session;
  return async (path, body, extra) => {
    const response = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin: base, 'content-type': 'application/json', 'x-service-timer': 'web',
        ...(session && { 'x-panel-session': session }), ...extra },
      body: JSON.stringify(body),
    });
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (response.ok && path === 'auth/login') session = response.headers.get('x-panel-session');
    return { status: response.status, data: await response.json() };
  };
}

test('the local remote signs tabs in separately on the native HTTPS listener', async t => {
  const host = createKiosk();
  const kiosk = host.boot();
  const credentials = { username: 'Example', password: randomUUID() };
  await kiosk.local('auth/setup', credentials);
  const server = await listen(kiosk);
  t.after(() => server.close());
  const address = 'https://127.0.0.1:' + server.httpsPort;
  const remote = await startRemote(pinnedKiosk(address, host.fingerprint));
  t.after(() => remote.close());
  const one = tab(remote.base), two = tab(remote.base);
  assert.equal((await one('timer')).status, 401);
  assert.equal((await one('auth/login', { ...credentials, password: 'wrong' })).status, 401);
  assert.equal((await one('auth/login', credentials)).status, 200);
  assert.equal((await two('timer')).status, 401);
  assert.equal((await two('auth/login', credentials)).status, 200);
  assert.deepEqual((await one('state')).data, { services: [] });
  assert.equal((await one('auth/logout', {})).status, 200);
  assert.equal((await one('timer')).status, 401);
  assert.equal((await two('timer')).data.account.username, 'Example');
});

test('the remote only forwards panel requests to the fixed set of kiosk routes', async t => {
  let count = 0;
  const remote = await startRemote({ dispatch() { count++; } });
  t.after(() => remote.close());
  const call = tab(remote.base);
  for (const path of ['display', 'operators', 'auth/setup', 'timer?x=1', 'update', 'settings']) {
    assert.equal((await call(path, {})).status, 404);
  }
  assert.equal((await call('auth/login', {}, { origin: 'https://other.example' })).status, 403);
  assert.equal((await call('auth/login', {}, { 'x-service-timer': '' })).status, 403);
  assert.equal((await call('auth/login', {}, { 'content-type': 'text/plain' })).status, 400);
  assert.equal((await call('auth/login', { text: 'a'.repeat(17000) })).status, 400);
  assert.equal(count, 0);
});

test('sample kiosk supports viewer, operator, review, loading and running without a real account', async t => {
  const remote = await startRemote(await demoKiosk());
  t.after(() => remote.close());
  const operator = tab(remote.base), viewer = tab(remote.base);
  assert.equal((await operator('auth/login', {})).data.account.role, 'operator');
  assert.equal((await viewer('auth/login', { role: 'viewer' })).data.account.role, 'viewer');
  const initial = (await viewer('timer')).data;
  const start = { action: 'start', revision: initial.revision, indexAtClick: 0 };
  assert.equal((await viewer('timer', start)).status, 403);
  assert.equal((await operator('timer', start)).status, 200);
  assert.equal((await operator('timer', start)).status, 409);
  const running = (await viewer('timer')).data;
  assert.ok(running.deadline);
  assert.equal((await operator('deselect', { revision: running.revision })).status, 200);
  assert.equal((await viewer('timer/history')).data.runs.length, 1);
  const idle = (await operator('timer')).data;
  assert.equal(idle.items, undefined);
  const { groups } = (await operator('pco/plans')).data;
  const planIds = groups.flatMap(g => g.serviceTypes.flatMap(type => type.plans.map(plan => plan.id)));
  const imported = (await operator('pco/import', { planIds })).data;
  assert.ok(imported.created.length);
  const { id } = imported.created[0];
  const plan = (await operator('timer/plan', { id })).data;
  assert.ok(plan.planHash);
  const loaded = await operator('timer', { action: 'load', revision: idle.revision, id, planHash: plan.planHash });
  assert.equal(loaded.data.id, id);
  assert.equal(loaded.data.deadline, null);
});
