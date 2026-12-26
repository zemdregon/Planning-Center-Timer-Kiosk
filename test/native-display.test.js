'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { certificate, createKiosk, setupToken } = require('./helpers/kiosk');

// All credentials, plans and certificates used in this fixture are synthetic.
test('native display enrollment, scope, timer synchronization, pairing, restart and revocation', async t => {
  const start = new Date(Date.now() - 30000).toISOString();
  const pco = http.createServer((req, res) => {
    const attrs = req.url.includes('/items?') ? [{ title:'Welcome', sequence:1, length:60 }, { title:'Message', sequence:2, length:300 }] : [{ starts_at:start, time_type:'service' }];
    res.end(JSON.stringify({ data: attrs.map((attributes,i) => ({ id:String(i+1), attributes })) }));
  }).listen(0,'127.0.0.1');
  await once(pco,'listening');
  t.after(() => { pco.close(); pco.closeAllConnections(); });
  const fixture = createKiosk({ pcoBase: 'http://127.0.0.1:' + pco.address().port, config: { pco: { apiKey: 'synthetic' },
    services: [{ id:'morning', name:'Sunday service', serviceId:'12', serviceTypeId:'11' }] } });
  let kiosk = fixture.boot();
  let admin = kiosk.phone();
  const owner = { username:'owner', password:'synthetic-password' };
  assert.equal((await admin('auth/setup', { ...owner, setupToken: setupToken(kiosk) })).status,200);
  // A TV, or a phone that has not signed in.
  const request = (route, { body, token } = {}) => kiosk.phone()(route, body, { headers: token && { authorization: 'Bearer ' + token } });
  const enroll = await admin('displays/enroll',{ name:'Auditorium' });
  assert.equal(enroll.status,200);
  assert.equal(enroll.data.fingerprint, crypto.createHash('sha256').update(certificate()).digest('hex'));
  assert.equal((await request('tv-display/snapshot')).status,401);
  const device = await request('tv-display/enroll',{ body:{ code:enroll.data.code } });
  assert.equal(device.status,200);
  const token = device.data.token;
  const read = () => request('tv-display/snapshot',{ token });
  assert.equal((await request('tv-display/enroll',{ body:{ code:enroll.data.code } })).status,401);
  assert.equal((await read()).data.active,false);
  for (const route of ['timer', 'timer/history', 'operators', 'displays', 'pco/status']) {
    assert.equal((await request(route, { token })).status, 401, route);
  }
  assert.equal((await request('timer',{ token, body:{action:'start'} })).status,401);
  assert.equal((await admin('displays')).data.displays[0].connected,true);
  assert.deepEqual(fixture.config().nativeDisplays, [{ id: device.data.id, name: 'Auditorium',
    tokenHash: crypto.createHash('sha256').update(token).digest('hex') }]);
  assert.ok(!JSON.stringify(fixture.config()).includes(token));
  let state = (await admin('timer')).data;
  async function command(action,args={}) {
    const result = await admin('timer',{ action, revision:state.revision,indexAtClick:state.index,...args });
    assert.equal(result.status,200,JSON.stringify(result.data)); state = result.data;
  }
  await command('load',{ id:'morning' });
  await command('timingMode',{ mode:'schedule', timeId:state.times[0].id });
  await command('start');
  let picture = (await read()).data;
  assert.equal(picture.title,'Welcome'); assert.equal(picture.deadline,state.deadline);
  assert.equal(picture.mode,'End item on time'); assert.equal(picture.next,'Message');
  await command('jump',{ index:1 });
  await command('hold'); await command('cue',{ text:'Stand by' });
  picture = (await read()).data;
  assert.equal(picture.title,'Message'); assert.equal(picture.hold,true); assert.equal(picture.cue,'Stand by'); assert.equal(picture.deadline,null);
  const phonePairing = await request('pairing/start',{ body:{} });
  assert.equal(phonePairing.status,200);
  assert.ok((await read()).data.pairing.emojis);
  assert.equal((await request('pairing/finish',{ body:{id:phonePairing.data.id,confirm:true}})).status,200);
  await admin('pairing/showqr',{});
  assert.ok((await read()).data.qr.rows.length >= 21);
  kiosk = fixture.boot();
  admin = kiosk.phone();
  assert.equal((await read()).data.cue,'Stand by');
  assert.equal((await admin('auth/login', owner)).status,200);
  assert.equal((await admin('displays/revoke',{ id:device.data.id })).status,200);
  assert.equal((await read()).status,401);
  kiosk = fixture.boot();
  assert.equal((await read()).status, 401);
  assert.deepEqual((await kiosk.local('displays')).data.displays, []);
});

test('a following TV shows ordinary pairing codes only after the kiosk has an administrator', async () => {
  const token = 'a'.repeat(64);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const kiosk = createKiosk({ config: { nativeDisplays: [{ id: '1', name: 'Hall', tokenHash }] } }).boot();
  const read = () => kiosk.phone()('tv-display/snapshot', undefined, { headers: { authorization: 'Bearer ' + token } });
  const setup = setupToken(kiosk);
  assert.equal((await read()).data.qr, null);
  await kiosk.phone()('auth/setup', { username: 'owner', password: 'synthetic-password', setupToken: setup });
  assert.ok((await read()).data.qr.rows.length);
});

test('display codes expire at five minutes and only 20 TVs can follow the kiosk', async () => {
  let clock = 0;
  const kiosk = createKiosk({ now: () => clock }).boot();
  await kiosk.local('auth/setup', { username: 'owner', password: 'synthetic-password' });
  const issue = name => kiosk.local('displays/enroll', { name });
  const enroll = code => kiosk.phone()('tv-display/enroll', { code });
  const first = await issue('Lobby');
  const expired = await issue('Hall');
  clock = 299999;
  const lobby = await enroll(first.data.code);
  assert.equal(lobby.status, 200);
  clock++;
  assert.equal((await enroll(expired.data.code)).status, 401);

  const replacement = await issue('Lobby replacement');
  for (let i = 1; i < 20; i++) {
    const { data } = await issue('Screen ' + i);
    assert.equal((await enroll(data.code)).status, 200);
  }
  assert.equal((await issue('Another')).status, 409);
  assert.equal((await enroll(replacement.data.code)).status, 409);
  assert.equal((await kiosk.local('displays/revoke', { id: lobby.data.id })).status, 200);
  assert.equal((await enroll(replacement.data.code)).status, 200);
  assert.equal((await kiosk.local('displays')).data.displays.length, 20);
});
