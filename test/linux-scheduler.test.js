'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createScheduler } = require('../tv-host/linux/scheduler');

const minute = 60000;
const start = new Date(2026, 7, 9, 9, 0).getTime();
const plan = id => ({ id, serviceId: id, serviceTypeId: '10' });
const at = (minutes, timeType = 'service') => ({ timeType, startsAt: new Date(start + minutes * minute).toISOString() });

// Drive the same scheduler that the Linux bundle ticks every 30 seconds.
function clock(plans, options = {}) {
  let time = start;
  const config = { services: Object.keys(plans).map(plan), tv: { autoOn: true, leadMinutes: 0 }, reboot: { cron: null } };
  const reads = [], power = [];
  const scheduler = createScheduler({
    config: () => config,
    saveServices: services => { config.services = services; },
    pco: {
      async listPlanTimes(id) {
        reads.push(id);
        return typeof plans[id] === 'function' ? plans[id]() : plans[id];
      },
    },
    credential: async () => 'synthetic',
    powerOn: async () => { power.push(time); return { ok: true }; },
    now: () => time,
    ...options,
  });
  return { config, reads, power, tick(minutes) {
    time = start + minutes * minute;
    return scheduler.tick();
  } };
}

test('a past rehearsal does not hide a service inside the same five-minute cache window', async () => {
  const { tick, reads, power } = clock({
    Sunday: [at(2), at(-1.5, 'rehearsal'), at(0, 'other'), { timeType: 'service', startsAt: 'bad date' }],
    Choir: [at(0, 'rehearsal'), at(2)],
    Archived: () => { throw new Error('Plan unavailable'); },
  });
  for (const minutes of [0, 0.5, 1, 1.5, 2, 2.5]) await tick(minutes);
  assert.deepEqual(power, [start, start + 2 * minute]);
  assert.deepEqual(reads, ['Sunday', 'Choir', 'Archived']);
});

test('cached schedules follow removals and new imports between ticks', async () => {
  const plans = { Sunday: [at(0)] };
  const { config, reads, tick, power } = clock(plans);
  await tick(-1);
  config.services = [];
  await tick(0);
  assert.deepEqual(power, []);
  plans.Choir = [at(1, 'rehearsal')];
  config.services = [plan('Choir')];
  await tick(1);
  assert.deepEqual(power, [start + minute]);
  assert.deepEqual(reads, ['Sunday', 'Choir']);
});

test('an empty schedule expires after five minutes or when the computer clock moves back', async () => {
  const plans = { Sunday: [] };
  const { tick, reads, power } = clock(plans);
  await tick(-5);
  plans.Sunday = [at(0)];
  await tick(-0.5);
  await tick(0);
  plans.Sunday = [at(-10)];
  await tick(-10);
  assert.deepEqual(power, [start, start - 10 * minute]);
  assert.equal(reads.length, 3);
});

test('a failed TV command can retry until the end of the late minute, then stops', async () => {
  let attempts = 0;
  const { tick } = clock({ Sunday: [at(0), at(10)] }, {
    powerOn: async () => {
      attempts++;
      if (attempts === 2) throw new Error('HDMI unavailable');
      return { ok: attempts === 3 };
    },
  });
  for (const minutes of [0, 0.5, 1, 1]) await tick(minutes);
  assert.equal(attempts, 3);
  await tick(10);
  await tick(11.01);
  assert.equal(attempts, 4);
});

test('a removed plan cannot turn on the TV when its last lookup finishes', async () => {
  const { config, tick, power } = clock({ Sunday: () => {
    config.services = [];
    return [at(0)];
  } });
  await tick(0);
  assert.deepEqual(power, []);
});

test('turning auto-on off or changing the lead while fetching a plan takes effect before power on', async () => {
  for (const change of [{ autoOn: false }, { leadMinutes: 5 }]) {
    const { config, tick, power } = clock({ Sunday: () => {
      Object.assign(config.tv, change);
      return [at(10)];
    } });
    config.tv.leadMinutes = 10;
    await tick(0);
    assert.deepEqual(power, []);
  }
});
