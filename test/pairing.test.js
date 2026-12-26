'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { certificate, createKiosk, symbols } = require('./helpers/kiosk');

const sha = text => crypto.createHash('sha256').update(text).digest();
const commitment = () => {
  const nonce = crypto.randomBytes(32).toString('base64');
  return { nonce, commit: sha(nonce).toString('base64url') };
};

test('every platform derives the same symbols', () => {
  assert.equal(symbols(Buffer.from('certificate'), Buffer.alloc(32, 7)), '🦊 🎩 🍇 🍉 🍩');
});

test('only the kiosk screen shows the symbols, and matching, cancel and expiry clear them', async () => {
  let clock = Date.now();
  const kiosk = createKiosk({ now: () => clock }).boot();
  const phone = kiosk.phone();
  let own;
  const begin = () => phone('pairing/start', { commit: (own = commitment()).commit });
  const reveal = (id, nonce = own.nonce) => phone('pairing/reveal', { id, nonce });
  // Both steps, as a phone does them.
  const start = async () => {
    const result = await begin();
    if (result.status === 200) assert.equal((await reveal(result.data.id)).status, 200);
    return result;
  };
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
  assert.equal(shown, symbols(certificate(), sha(`${seen.nonce}.${own.nonce}`)));
  assert.equal((await finish('wrong', true)).status, 409);
  assert.equal((await finish(seen.id, true)).status, 200);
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

test('the symbols exist only after the phone reveals the number it committed to', async () => {
  let clock = Date.now();
  const kiosk = createKiosk({ now: () => clock }).boot();
  const phone = kiosk.phone();
  await kiosk.local('auth/setup', { username: 'owner', password: 'synthetic-password' });
  assert.equal((await phone('pairing/start', {})).status, 400, 'no commitment, no pairing');

  const own = commitment();
  const { data } = await phone('pairing/start', { commit: own.commit });
  assert.equal(data.emojis, undefined);
  assert.equal(kiosk.display().symbols, null);
  assert.equal((await phone('pairing/finish', { id: data.id, confirm: true })).status, 409);

  clock += 5000;
  const second = commitment();
  const next = (await phone('pairing/start', { commit: second.commit })).data;
  assert.equal((await phone('pairing/reveal', { id: next.id, nonce: commitment().nonce })).status, 400, 'another number');
  assert.equal(kiosk.display().symbols, null);
  assert.equal((await phone('pairing/reveal', { id: next.id, nonce: second.nonce })).status, 409, 'one try only');

  clock += 5000;
  const third = commitment();
  const last = (await phone('pairing/start', { commit: third.commit })).data;
  assert.equal((await phone('pairing/reveal', { id: last.id, nonce: third.nonce })).status, 200);
  const shown = kiosk.display().symbols;
  assert.equal(shown, symbols(certificate(), sha(`${last.nonce}.${third.nonce}`)));
  assert.equal((await phone('pairing/reveal', { id: last.id, nonce: third.nonce })).status, 409);
  assert.equal(kiosk.display().symbols, shown);
});
