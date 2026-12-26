'use strict';

// Runs kiosk/update.sh with stand-ins for the download and checksum tools.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, '..', 'kiosk', 'update.sh');

function run(tag, installEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-update-'));
  const bin = path.join(dir, 'bin'), source = path.join(dir, 'source');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(source, 'kiosk'), { recursive: true });
  fs.writeFileSync(path.join(source, 'package.json'), '{}');
  fs.writeFileSync(path.join(source, 'kiosk', 'install.sh'),
    `#!/bin/sh\necho "$KIOSK_BROWSER_USER,$KIOSK_CONTROL_USER" > "${dir}/installed"\n`, { mode: 0o755 });
  const tool = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  tool('curl', `echo "$@" >> "${dir}/downloads"`);
  tool('sha256sum', 'exit 0');
  tool('tar', `while [ "$1" != "-C" ]; do shift; done\ncp -R "${source}/." "$2"`);
  if (installEnv) fs.writeFileSync(path.join(dir, '.install-env'), installEnv(dir));
  const result = spawnSync('bash', [script, tag], { encoding: 'utf8', env: {
    PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, KIOSK_CONFIG_DIR: dir } });
  const read = name => fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null;
  const out = { status: result.status, installed: read('installed'), downloads: read('downloads'), ran: read('ran') };
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

test('the updater keeps the recorded users and runs nothing else from that file', { skip: process.platform === 'win32' }, () => {
  const result = run('2026.9.100', dir =>
    `KIOSK_BROWSER_USER=screen\nKIOSK_CONTROL_USER=control\necho changed > "${dir}/ran"\nPATH=/nowhere\n`);
  assert.equal(result.status, 0);
  assert.equal(result.installed, 'screen,control\n');
  assert.equal(result.ran, null);
});

test('the updater ignores a user name that is not one', { skip: process.platform === 'win32' }, () => {
  const result = run('v2026.8.5-beta.2', dir => `KIOSK_BROWSER_USER=$(echo x > ${dir}/ran)\nKIOSK_CONTROL_USER=root\n`);
  assert.equal(result.installed, ',\n');
  assert.equal(result.ran, null);
});

test('the updater downloads only for a version tag', { skip: process.platform === 'win32' }, () => {
  for (const tag of ['../../other/repo', '2026.9.100/../x', 'latest', '1.0 x']) {
    const result = run(tag);
    assert.notEqual(result.status, 0, tag);
    assert.equal(result.downloads, null, tag);
  }
});
