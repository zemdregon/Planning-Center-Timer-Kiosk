'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createKiosk } = require('./helpers/kiosk');
const { startMockPco } = require('./helpers/mock-pco');

const start = Date.parse('2026-08-09T14:00:00Z');

function legacyKiosk(now, overrides = {}) {
  const kiosk = createKiosk({ now });
  const items = [{ title: 'Reading', seconds: 60 }];
  kiosk.storage.set('host.timer.json', JSON.stringify({
    revision: 'old', id: 'morning', name: 'Morning', items, order: items,
    times: [], index: 0, deadline: start + 10000, remaining: 60000, ...overrides,
  }));
  return kiosk;
}

test('a running timer from before service history keeps its first partial run across restarts', async () => {
  let now = start;
  const kiosk = legacyKiosk(() => now);
  const first = kiosk.boot();
  const { active } = (await first.local('timer/history')).data;
  assert.equal(active.partial, true);
  assert.equal(active.openedAt, start);
  assert.equal(active.actualMs, 0);
  assert.equal(active.startedAt, null);

  // No operator command saved the new run before this restart.
  now += 12500;
  const second = kiosk.boot();
  const resumed = (await second.local('timer/history')).data.active;
  assert.equal(resumed.id, active.id);
  assert.equal(resumed.startedAt, start);
  assert.equal(resumed.actualMs, 12500);
  const timer = (await second.local('timer')).data;
  assert.equal(timer.deadline, start + 10000);
  assert.equal(timer.revision, 'old');
  assert.deepEqual((await second.local('timer/events')).data.events, []);
  assert.equal((await second.local('deselect', {})).status, 200);
  assert.deepEqual((await kiosk.boot().local('timer/history')).data, {
    active: null, runs: [{ ...resumed, endedAt: now, reason: 'deselect' }],
  });
});

test('a failed checkpoint write leaves the old timer intact and retries on the next command', async () => {
  let now = start;
  const kiosk = legacyKiosk(() => now);
  const original = kiosk.timerFile();
  let writes = 0;
  kiosk.storage.set = function (name, value) {
    if (name === 'host.timer.json') {
      writes++;
      throw new Error('Storage full');
    }
    return Map.prototype.set.call(this, name, value);
  };
  const { local } = kiosk.boot();
  assert.equal(writes, 1);
  assert.equal(kiosk.timerFile(), original);
  const { active } = (await local('timer/history')).data;
  now += 3000;
  assert.equal((await local('timer', { action: 'pause', revision: 'old' })).status, 502);
  assert.equal(kiosk.timerFile(), original);
  delete kiosk.storage.set;
  now += 4000;
  assert.equal((await local('timer', { action: 'pause', revision: 'old' })).status, 200);
  now += 5000;
  const second = kiosk.boot();
  const resumed = (await second.local('timer/history')).data.active;
  assert.equal(resumed.id, active.id);
  assert.equal(resumed.actualMs, 7000);
  assert.deepEqual((await second.local('timer/events')).data.events.map(event => event.action), ['pause']);
});

test('history counts only running segments, snapshots replacements and summarizes finished runs', async t => {
  let now = start;
  const pco = await startMockPco({ items: [{ title: 'Welcome', length: 10 }, { title: 'Talk', length: 30 }] });
  t.after(() => pco.close());
  const kiosk = createKiosk({ now: () => now, pcoBase: 'http://127.0.0.1:' + pco.port + '/services/v2',
    config: { pco: { apiKey: 'synthetic' }, services: [
      { id: 'morning', name: 'Morning', serviceId: '90197325', serviceTypeId: '10' },
    ] } });
  let { local } = kiosk.boot();
  const history = async () => (await local('timer/history')).data;
  const summary = async () => (await local('timer/history/summary')).data;
  async function command(action, fields = {}) {
    const { revision } = (await local('timer')).data;
    const result = await local('timer', { action, revision, ...fields });
    assert.equal(result.status, 200, JSON.stringify(result.data));
  }
  await command('load', { id: 'morning' });
  now += 30000;
  await command('start');
  now += 12500;
  await command('jump', { index: 1 });
  now += 3000;
  await command('pause');
  now += 20000;
  await command('start');
  now += 2750;
  await command('hold');
  now += 12000;
  await command('releaseHold');
  now += 5000;
  const { active } = await history();
  assert.equal(active.startedAt, start + 30000);
  assert.deepEqual(active.items.map(item => item.actualMs), [12500, 5750]);
  assert.equal(active.actualMs, 18250);
  assert.equal(active.varianceMs, -21750);
  assert.deepEqual(await summary(), { count: 0, actualMs: 0, plannedSeconds: 0, varianceMs: 0 });

  await command('load', { id: 'morning' });
  const replacement = await history();
  assert.notEqual(replacement.active.id, active.id);
  assert.equal(replacement.active.startedAt, null);
  assert.deepEqual(replacement.runs, [{ ...active, reason: 'replaced', endedAt: now }]);
  await command('start');
  now += 40000;
  assert.equal((await history()).active.actualMs, 40000);
  now += 30000;
  ({ local } = kiosk.boot());
  assert.equal((await history()).active.actualMs, 70000);
  assert.equal((await local('deselect', {})).status, 200);
  assert.equal((await local('deselect', {})).status, 200);
  const finished = await history();
  assert.equal(finished.active, null);
  assert.deepEqual(finished.runs.map(run => run.id), [replacement.active.id, active.id]);
  assert.deepEqual(finished.runs[1], replacement.runs[0]);
  assert.deepEqual(await summary(), { count: 2, actualMs: 88250, plannedSeconds: 80, varianceMs: 8250 });
});
