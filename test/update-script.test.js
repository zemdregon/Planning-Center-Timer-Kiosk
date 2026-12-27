'use strict';

// Runs kiosk/update.sh with stand-ins for the download and checksum tools.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, '..', 'kiosk', 'update.sh');

function run(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-update-'));
  const bin = path.join(dir, 'bin'), source = path.join(dir, 'source');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(source, 'kiosk'), { recursive: true });
  fs.writeFileSync(path.join(source, 'package.json'), '{}');
  fs.writeFileSync(path.join(source, 'kiosk', 'install.sh'),
    `#!/bin/sh\necho installed > "${dir}/installed"\n`, { mode: 0o755 });
  const tool = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  tool('curl', `echo "$@" >> "${dir}/downloads"`);
  tool('sha256sum', 'exit 0');
  tool('tar', `while [ "$1" != "-C" ]; do shift; done\ncp -R "${source}/." "$2"`);
  const result = spawnSync('bash', [script, tag], { encoding: 'utf8', env: {
    PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, KIOSK_CONFIG_DIR: dir } });
  const read = name => fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null;
  const out = { status: result.status, installed: read('installed'), downloads: read('downloads') };
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

test('the updater runs the extracted installer for stable and prerelease tags', { skip: process.platform === 'win32' }, () => {
  for (const tag of ['2026.9.100', 'v2026.8.5-beta.2']) {
    const result = run(tag);
    assert.equal(result.status, 0, tag);
    assert.equal(result.installed, 'installed\n', tag);
    assert.ok(result.downloads.includes('/releases/download/' + tag + '/'), tag);
  }
});

test('the updater downloads only for a version tag', { skip: process.platform === 'win32' }, () => {
  for (const tag of ['../../other/repo', '2026.9.100/../x', 'latest', '1.0 x']) {
    const result = run(tag);
    assert.notEqual(result.status, 0, tag);
    assert.equal(result.downloads, null, tag);
  }
});
