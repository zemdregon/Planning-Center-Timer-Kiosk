'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createKiosk } = require('./helpers/kiosk');

function fixture() {
  return createKiosk({
    config: { pco: { apiKey: 'synthetic' }, services: [
      { id: 'saved', name: 'Sunday', serviceId: '1', serviceTypeId: '10' },
      { id: 'other', name: 'Evening', serviceId: '2', serviceTypeId: '10' },
    ] },
    services: ({ pathname }) => [200, { data: pathname.endsWith('/items')
      ? [{ id: '1', attributes: { title: 'Welcome', length: 60 } }] : [] }],
  });
}

test('a saved-service dialog cannot delete a newly loaded service after a restart', async () => {
  const f = fixture();
  const { local } = f.boot();
  const dialog = (await local('state')).data;
  const revision = (await local('timer')).data.revision;
  const loaded = await local('timer', { action: 'load', id: 'saved', revision });
  assert.equal(loaded.status, 200);
  const restarted = f.boot();
  assert.equal((await restarted.local('services/remove', { id: 'saved', revision })).status, 409);
  assert.equal(dialog.timerRevision, revision);
  assert.equal((await restarted.local('state')).data.services.length, 2);
  assert.ok(restarted.display().active);
  assert.deepEqual((await restarted.local('timer/history')).data.runs, []);
  const current = (await restarted.local('state')).data;
  assert.equal(current.timerRevision, loaded.data.revision);
  assert.equal((await restarted.local('services/remove', { id: 'saved', revision: current.timerRevision })).status, 200);
  assert.equal(restarted.display().active, false);
  assert.equal((await restarted.local('timer/history')).data.runs[0].reason, 'deleted');
  assert.equal((await restarted.local('services/remove', { id: 'other' })).status, 200);
});

test('a second operator cannot clear or replace a timer after a new hold is released', async () => {
  const { local } = fixture().boot();
  const send = async (action, revision) => {
    const reply = await local('timer', { action, id: 'saved', revision });
    assert.equal(reply.status, 200);
    return reply.data.revision;
  };
  const loaded = await send('load', (await local('timer')).data.revision);
  const held = await send('hold', loaded);
  assert.equal((await local('services/remove', { id: 'saved', revision: held })).data.code, 'held');
  const released = await send('releaseHold', held);
  for (const revision of [loaded, held, '', null]) {
    assert.equal((await local('deselect', { revision })).status, 409);
    assert.equal((await local('timer', { action: 'load', id: 'other', revision })).status, 409);
  }
  assert.equal((await local('state')).data.activeServiceId, 'saved');
  assert.equal((await local('deselect', { revision: released })).status, 200);
});
