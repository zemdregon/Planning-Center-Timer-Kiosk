'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const installer = path.join(__dirname, '..', 'kiosk', 'install.sh');
const distro = process.platform === 'linux' && fs.existsSync('/etc/os-release')
  && /^ID="?(debian|ubuntu|raspbian)"?$/m.test(fs.readFileSync('/etc/os-release', 'utf8'));

test('the installer uses the system service accounts or explicit overrides', { skip: !distro }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-install-'));
  try {
    const bin = path.join(dir, 'bin');
    const config = path.join(dir, 'config');
    const accounts = path.join(dir, 'accounts');
    fs.mkdirSync(bin);
    fs.mkdirSync(config);
    fs.writeFileSync(path.join(config, '.install-env'), 'KIOSK_BROWSER_USER=oldbrowser\nKIOSK_CONTROL_USER=oldcontrol\n');

    function stub(name, body) {
      fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
    }

    stub('chromium', 'exit 0');
    stub('dpkg', 'echo amd64');
    stub('npm', 'exit 0');
    stub('systemctl', [
      '[ "$1 $2 $3" = "show --property=User --value" ] || exit 1',
      '[ -z "$NO_INSTALLED_USERS" ] || exit 1',
      'case "$4" in',
      '  kiosk-browser.service) echo screen ;;',
      '  kiosk-control.service) echo control ;;',
      '  *) exit 1 ;;',
      'esac',
    ].join('\n'));
    // The browser exists and has a usable home. Stop at the first attempted
    // account creation, before the installer writes any system files.
    stub('id', 'echo "$2" >> "$ACCOUNTS"\n[ "$(wc -l < "$ACCOUNTS")" -eq 1 ]');
    stub('getent', 'echo "$2:x:1001:1001::/:/bin/bash"');
    stub('useradd', 'exit 42');

    for (const [options, expected] of [
      [{}, 'screen\ncontrol\n'],
      [{ KIOSK_BROWSER_USER: 'operator', KIOSK_CONTROL_USER: 'timer' }, 'operator\ntimer\n'],
      [{ NO_INSTALLED_USERS: '1' }, 'kiosk\nkiosk\n'],
    ]) {
      fs.writeFileSync(accounts, '');
      const result = spawnSync('bash', [installer], { encoding: 'utf8', env: {
        PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
        KIOSK_CONFIG_DIR: config,
        KIOSK_DEST_DIR: path.join(dir, 'dest'),
        KIOSK_SKIP_PACKAGES: '1',
        ACCOUNTS: accounts,
        ...options,
      } });
      assert.equal(result.status, 42, result.stderr || result.stdout);
      assert.equal(fs.readFileSync(accounts, 'utf8'), expected);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
