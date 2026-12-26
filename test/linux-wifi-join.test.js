'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createKiosk } = require('./helpers/kiosk');

function setupWifi(commands = {}) {
  const radio = { addresses: [], uptime: 0 };
  const fixture = createKiosk({
    radio, device: { wifi: true, setup: 'hotspot' },
    commands: {
      'wifi-devices': () => ({ ok: true, out: 'wifi:disconnected::wlan0\n' }),
      ...commands,
    },
  });
  const kiosk = fixture.boot();
  return { kiosk, radio, count: name => fixture.ran.filter(entry => entry.name === name).length };
}

test('a phone stays on the setup hotspot when its Wi-Fi details cannot be passed to NetworkManager', async () => {
  const { kiosk, radio, count } = setupWifi();
  radio.uptime = 30000;
  await kiosk.watch();
  const phone = kiosk.phone('10.42.0.2');
  const code = new URL(kiosk.display().locator).searchParams.get('networkToken');
  const options = { headers: { 'x-network-token': code } };
  const before = count('hotspot-stop');
  for (const [ssid, password] of [
    ['-Hall', ''], ['Hall', '-secret'], ['Hall', 'é'.repeat(65)], ['📻'.repeat(9), ''],
    ['Hall\u0085', ''], ['Hall', 'ok\u009f'], ['Hall', '\ud800'], ['\udfff', ''],
  ]) {
    assert.equal((await phone('network/join', { ssid, password }, options)).status, 400);
    assert.equal((await kiosk.local('wifi/connect', { ssid, password })).status, 400);
  }
  assert.equal(count('wifi-connect'), 0);
  assert.equal(count('hotspot-stop'), before);
  assert.ok(kiosk.display().network.hotspot);
  assert.equal((await kiosk.local('wifi/connect', { ssid: '📻'.repeat(8), password: 'é'.repeat(64) })).status, 200);
  assert.equal(count('wifi-connect'), 1);
});
