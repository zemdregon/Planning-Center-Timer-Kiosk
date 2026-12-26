'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { certificate, createKiosk, symbols } = require('./helpers/kiosk');

test('every platform derives the same symbols', () => {
  assert.equal(symbols(Buffer.from('certificate'), Buffer.alloc(32, 7)), '🦊 🎩 🍇 🍉 🍩');
});

test('the QR includes at most five addresses and replaces the setup token at three minutes', () => {
  let clock = 0;
  const fixture = createKiosk({ now: () => clock });
  const kiosk = fixture.boot();
  const addresses = Array.from({ length: 6 }, (_, i) => 'https://192.0.2.' + (i + 1) + ':8443');
  const scan = () => new URL(kiosk.display(addresses).locator).searchParams;
  const qr = scan();
  assert.deepEqual(qr.getAll('address'), addresses.slice(0, 5));
  assert.equal(qr.get('id'), fixture.fingerprint);
  const token = qr.get('setupToken');
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  clock = 179999;
  assert.equal(scan().get('setupToken'), token);
  clock++;
  const fresh = scan().get('setupToken');
  assert.match(fresh, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(fresh, token);
});

test('only the kiosk screen shows the symbols, and matching, cancel and expiry clear them', async () => {
  let clock = Date.now();
  const kiosk = createKiosk({ now: () => clock }).boot();
  const phone = kiosk.phone();
  const start = () => phone('pairing/start', {});
  const finish = (id, confirm) => phone('pairing/finish', { id, confirm });
  assert.equal((await start()).status, 409, 'a new kiosk is set up with its code instead');
  await kiosk.local('auth/setup', { username: 'owner', password: 'synthetic-password' });

  const first = (await start()).data;
  assert.equal(first.emojis, undefined);
  assert.equal((await start()).status, 409);
  assert.equal((await finish(first.id, true)).status, 409, 'nobody has seen the symbols yet');
  clock += 5000;
  const seen = (await start()).data;
  const shown = kiosk.display().symbols;
  assert.equal(new Set(shown.split(' ')).size, 5);
  assert.equal(shown, symbols(certificate(), Buffer.from(seen.nonce, 'base64')));
  assert.equal((await finish('wrong', true)).status, 409);
  assert.equal((await finish(seen.id, true)).status, 200);
  assert.equal((await finish(seen.id, true)).status, 409);
  assert.equal((await phone('auth/status')).data.authenticated, false);
  assert.equal((await phone('timer')).status, 401, 'pairing still requires a separate sign-in');
  assert.equal(kiosk.display().symbols, null);
  assert.equal((await start()).status, 429);

  clock += 5000;
  const next = (await start()).data;
  assert.notEqual(next.nonce, first.nonce);
  assert.equal((await finish(next.id, false)).status, 200);
  assert.equal(kiosk.display().symbols, null);
  clock += 5000;
  const last = (await start()).data;
  clock += 30000;
  assert.equal(kiosk.display().symbols, null);
  assert.equal((await finish(last.id, true)).status, 409);
});

test('the kiosk shows symbols to one phone at a time, at most five times in two minutes', async () => {
  let clock = 0;
  const kiosk = createKiosk({ now: () => clock }).boot();
  await kiosk.local('auth/setup', { username: 'owner', password: 'synthetic-password' });
  const phone = kiosk.phone(), other = kiosk.phone('192.0.2.11');
  const start = client => client('pairing/start', {});
  for (let i = 0; i < 5; i++) {
    clock = i * 5000;
    const { status, data } = await start(phone);
    assert.equal(status, 200);
    assert.equal(data.ttl, 30000);
    assert.equal((await start(other)).status, 409);
    assert.ok(kiosk.display().symbols);
    assert.equal((await phone('pairing/finish', { id: data.id, confirm: true })).status, 200);
  }
  clock = 119999;
  assert.equal((await start(other)).status, 429);
  assert.equal(kiosk.display().symbols, null);
  clock = 120000;
  assert.equal((await start(other)).status, 200);
  clock += 29999;
  assert.equal(kiosk.display().symbolsTtl, 1);
  clock++;
  assert.equal((await start(phone)).status, 200);
});
