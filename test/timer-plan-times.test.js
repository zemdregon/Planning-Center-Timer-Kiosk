'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { createKiosk } = require('./helpers/kiosk');

// Both services start at 1:30 on the day the clock goes back. Planning
// Center sends an explicit offset, independent of the kiosk's time zone.
const first = '2030-11-03T01:30:00-04:00';
const second = '2030-11-03T01:30:00-05:00';
const anchor = Date.parse(second);

async function rehearsal(t, now, { serviceSeconds = 600, excluded = [] } = {}) {
  const items = [
    { title: 'Warmup', service_position: 'pre', length: 2400 },
    { title: 'Welcome', length: serviceSeconds },
    { title: 'Exit', service_position: 'post', length: 1200 },
  ];
  const times = [{ id: 'late', attributes: { starts_at: second } },
    { id: 'early', attributes: { starts_at: first } }];
  const included = excluded.map(([item, time]) => ({
    type: 'ItemTime', attributes: { exclude: true },
    relationships: { item: { data: { id: String(item) } }, plan_time: { data: { id: time } } },
  }));
  const server = http.createServer((req, res) => {
    const data = items.map((attributes, i) => ({ id: String(i), attributes }));
    res.end(JSON.stringify(req.url.includes('/items?') ? { data, included } : { data: times }));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const fixture = createKiosk({ now, pcoBase: 'http://127.0.0.1:' + server.address().port,
    config: { pco: { apiKey: 'test' }, services: [{ id: 'service', name: 'Morning', serviceTypeId: '11', serviceId: '12' }] } });
  let kiosk = fixture.boot();
  const read = async () => (await kiosk.local('timer')).data;
  async function command(action, fields = {}) {
    const { revision, index } = await read();
    const result = await kiosk.local('timer', { action, revision, indexAtClick: index, ...fields });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const load = () => command('load', { id: 'service' });
  return { load, read, command, restart() { kiosk = fixture.boot(); } };
}

test('choose a service in pre-roll over a nearer finished service across the repeated hour', async t => {
  let now = anchor - 2400_001;
  const f = await rehearsal(t, () => now);
  assert.equal((await f.load()).planTimeId, 'early');
  await f.command('timingMode', { mode: 'schedule' });
  now++;
  const loaded = await f.load();
  assert.equal(loaded.planTimeId, 'late');
  assert.equal(loaded.timingMode, 'schedule');
  assert.equal(loaded.remaining, 2400_000);
  assert.equal(loaded.variance.expectedStartAt, anchor);
  assert.equal(loaded.variance.expectedFinishAt, anchor + 600_000);
  f.restart();
  assert.equal((await f.command('start')).deadline, anchor);
});

test('a service still in progress takes priority over another warmup', async t => {
  const f = await rehearsal(t, () => anchor - 900_000, { serviceSeconds: 3000 });
  assert.equal((await f.load()).planTimeId, 'early');
});

test('exclude warmup and unplayable times when selecting a default', async t => {
  const f = await rehearsal(t, () => anchor - 2400_000, { excluded: [[0, 'late']] });
  assert.equal((await f.load()).planTimeId, 'early');
  const other = await rehearsal(t, () => anchor, { excluded: [[0, 'late'], [1, 'late'], [2, 'late']] });
  const loaded = await other.load();
  assert.equal(loaded.planTimeId, 'early');
  assert.equal((await other.command('timingMode', { mode: 'schedule' })).planTimeId, 'early');
});
