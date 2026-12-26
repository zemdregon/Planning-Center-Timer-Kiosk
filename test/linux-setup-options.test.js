'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const installer = fs.readFileSync(path.join(__dirname, '../kiosk/install.sh'), 'utf8');
const linux = { skip: process.platform !== 'linux' };

// Only run the settings and port drop-in sections, in a private directory.
function settings(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-ports-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const file = path.join(cwd, 'settings');
  const drop = path.join(cwd, 'unit.d/ports.conf');
  const script = [
    'set -euo pipefail',
    'fail() { echo "$1" >&2; exit 1; }',
    'SETTINGS=settings; drop=unit.d; REPO=example/kiosk',
    installer.match(/^valid_port\(\)[\s\S]+?(?=^# --- What this computer)/m)[0],
    installer.match(/^if \[\[ ! -f "\$SETTINGS"[\s\S]+?(?=^# A phone can choose)/m)[0],
    installer.match(/^drop=.+\n([\s\S]+?)(?=^# --- What older releases)/m)[1],
  ].join('\n');
  assert.doesNotMatch(script, /\/etc\/|^\s*systemctl|apt-get|curl/m);
  return (env = {}, previous) => {
    if (previous === undefined) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, previous);
    const result = spawnSync('bash', ['-c', script], {
      cwd, encoding: 'utf8', env: { PATH: process.env.PATH, old_port: '', ...env },
    });
    return {
      ...result,
      config: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null,
      capability: fs.existsSync(drop) ? fs.readFileSync(drop, 'utf8') : null,
    };
  };
}

test('dedicated setup keeps 8443 first and grants low-port access only below 1024', linux, t => {
  const run = settings(t);
  for (const port of [1, 443, 999, 1000, 1023, 1024, 8443, 65535]) {
    const result = run({ KIOSK_PANEL_PORT: String(port) });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.config.split('\n')[1], 'SERVICE_TIMER_PORTS=8443' + (port === 8443 ? '' : ',' + port));
    assert.equal(result.capability, port < 1024 ? '[Service]\nAmbientCapabilities=CAP_NET_BIND_SERVICE\n' : null);
  }
  assert.match(run({ old_port: '1001' }).capability, /CAP_NET_BIND_SERVICE/);
  assert.equal(run({ old_port: '99999' }).capability, null);
});

test('explicit bad ports stop setup before writing settings', linux, t => {
  const run = settings(t);
  for (const port of ['0', '080', '-1', '1.5', '65536', '8443,443', 'abc']) {
    const result = run({ KIOSK_PANEL_PORT: port });
    assert.equal(result.status, 1, port);
    assert.match(result.stderr, /KIOSK_PANEL_PORT/);
    assert.equal(result.config, null);
  }
});

test('repeat setup honors the saved list and explains how to change it', linux, t => {
  const run = settings(t);
  const previous = 'SERVICE_TIMER_PORTS="8443, 1023, 9443"\nSERVICE_TIMER_SETUP=off\n';
  const kept = run({ KIOSK_PANEL_PORT: '8443', KIOSK_SETUP: 'auto' }, previous);
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(kept.config, previous);
  assert.match(kept.stdout, /Keeping settings/);
  assert.match(kept.capability, /CAP_NET_BIND_SERVICE/);
  const changed = run({}, previous + 'SERVICE_TIMER_PORTS=8443\n');
  assert.equal(changed.status, 0, changed.stderr);
  assert.equal(changed.capability, null);
});
