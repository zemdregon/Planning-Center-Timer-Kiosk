'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: turn } = require('node:timers/promises');
const { createKiosk } = require('./helpers/kiosk');

// One upcoming plan per service type. Delay just the plan requests so
// the real bundle handles overlapping commands and out-of-order replies.
function catalog(count, getPlans, now) {
  const calls = [];
  const kiosk = createKiosk({ config: { pco: { apiKey: 'synthetic' } }, now,
    async services({ pathname }) {
      calls.push(pathname);
      if (pathname.endsWith('/folders')) return [200, { data: [] }];
      if (pathname.endsWith('/service_types')) {
        return [200, { data: Array.from({ length: count }, (_, i) => ({
          id: String(i + 1), attributes: { name: 'Service ' + (i + 1) },
        })) }];
      }
      const id = pathname.split('/').at(-2);
      const status = await getPlans(id);
      return [status, { data: [{ id, attributes: { title: 'Plan ' + id } }] }];
    },
  }).boot();
  return { ...kiosk, calls };
}

test('large plan pickers share work while open and keep service order', async () => {
  let active = 0, peak = 0;
  const { local, calls } = catalog(100, async id => {
    peak = Math.max(peak, ++active);
    await turn();
    if (id === '1') await turn();
    active--;
    return 200;
  });
  const [plans, first, second] = await Promise.all([
    local('pco/plans'), local('pco/import', { planIds: ['99'] }), local('pco/import', { planIds: ['99', '100'] }),
  ]);
  assert.equal(plans.status, 200);
  assert.deepEqual(plans.data.groups[0].serviceTypes.map(type => type.name),
    Array.from({ length: 100 }, (_, i) => 'Service ' + (i + 1)));
  assert.equal(peak, 4);
  assert.equal(calls.length, 102);
  assert.equal(first.data.created.length + second.data.created.length, 2);
  assert.equal((await local('state')).data.services.length, 2);
  const next = await local('pco/plans');
  assert.equal(calls.length, 204, 'reopening the picker reads a fresh catalog');
  assert.equal(next.data.groups[0].serviceTypes[98].plans[0].existing, true);
});

test('a rate limit stops queued catalog requests and a retry starts fresh', async () => {
  let limited = true;
  const { local, calls } = catalog(60, async id => {
    if (limited && id === '1') return 429;
    await turn();
    return 200;
  });
  const failed = await local('pco/import', { planIds: ['2'] });
  assert.equal(failed.status, 429);
  await turn();
  await turn();
  assert.equal(calls.length, 6);
  assert.deepEqual((await local('state')).data.services, []);
  limited = false;
  assert.equal((await local('pco/import', { planIds: ['2'] })).data.created.length, 1);
});

test('late replies across several requests do not silently import a service', async () => {
  let clock = Date.UTC(2026, 9, 1);
  const { local, calls } = catalog(30, async () => {
    await turn();
    clock += 3000;
    return 200;
  }, () => clock);
  const result = await local('pco/import', { planIds: ['1'] });
  assert.equal(result.status, 502);
  assert.equal(result.data.code, 'timeout');
  assert.ok(calls.length < 32);
  assert.deepEqual((await local('state')).data.services, []);
});
