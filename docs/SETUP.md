# Set up a Linux kiosk

This guide turns a Raspberry Pi, a mini PC or any other computer with a TV into
a Service Timer kiosk. For NixOS, Windows, macOS and TVs, see
[PLATFORMS.md](PLATFORMS.md). Pairing and sign-in are the same everywhere.

> [!IMPORTANT]
> Use the installer and package from the same native build. These checks
> require the scripts from this revision. Older releases
> such as 2026.8.4 and 2026.8.5-beta.2 use a web panel and have no standalone
> `install.sh`. If the latest release has no native package, use a
> [local build](#use-a-local-package) or wait for a native release.

## What you need

| System | Oldest version | Computers |
| --- | --- | --- |
| Ubuntu | 24.04 | 64-bit PC (amd64) or ARM (arm64) |
| Debian | 13 | 64-bit PC or ARM |
| Raspberry Pi OS, 64-bit | the version based on Debian 13 | Raspberry Pi 3 or newer |

The app needs GTK 4.14 and libadwaita 1.5. Check `dpkg --print-architecture`
for `amd64` or `arm64`. A 32-bit OS on a 64-bit board still needs replacing.

- **Keep the desktop** if someone also uses the computer for other work.
  [Install just the package](#desktop-installation). The app uses your desktop
  account and network settings.
- **Dedicate the computer** if it should start the kiosk automatically. The
  installer creates a systemd service that runs as `kiosk` with separate
  [data and settings](PLATFORMS.md#linux-ubuntu-debian-raspberry-pi-os).
  A desktop trial does not provision this account.

## 1. Install

### Dedicated kiosk

Run the installer from a text console
(Ctrl+Alt+F2) or an existing SSH session. Save your work first. Installation
stops the desktop login manager, which can end a graphical terminal session.
The kiosk takes over the screen and starts at boot. Keep the name of your
login manager in case you want to [bring it back](#restore-the-login-screen).

For a release install, first confirm the [latest stable release](https://github.com/Paperboypaddy/Planning-Center-Timer-Kiosk/releases/latest)
has `install.sh`, `checksums-linux.txt` and the `.deb` for your architecture.
Download its installer into an empty directory. You need internet, `curl` and
`ca-certificates`.

```bash
curl -fsSLO https://github.com/Paperboypaddy/Planning-Center-Timer-Kiosk/releases/latest/download/install.sh
```

Check the target computer with this version of the installer. Run the check
without sudo. Include any [installer options](#installer-options) you intend to use.

```bash
bash install.sh --check
```

This checks the OS, architecture, local tools and systemd. It reports enabled
login managers the installer would disable and warns if `nmcli` is missing.
It makes no changes and cannot verify release availability, package contents,
Wi-Fi hardware or TV support. If a check fails, correct the problem and repeat it.
When ready, repeat your options on the actual installation command.

```bash
sudo bash install.sh
```

**Installation complete** means systemd has started the session. Allow
a few seconds for the app to start, or at least ten without a screen.
Run `service-timer-status` without sudo to check the local connection.
If it fails, see [diagnostics](#when-something-is-wrong).

On a new kiosk, wait for **Set up Service Timer** on the TV or use
[nearby setup](#set-up-without-a-screen) without a screen.

### Desktop installation

Download the single matching `.deb` package from the
[releases page](https://github.com/Paperboypaddy/Planning-Center-Timer-Kiosk/releases)
and install it. **Service Timer** then appears with your other apps.

```bash
sudo apt install ./service-timer_*.deb
```

Launch the app from the desktop or run `service-timer --windowed` in a terminal.

### Use a local package

If you [built the native package](DEVELOPMENT.md#build-a-linux-package)
or have the matching `.deb`, use the corresponding source tree and
a trusted package for this computer. Put just that package in `out/`.
From the repository root on the dedicated kiosk, run the check first.

```bash
deb="$(printf '%s\n' out/service-timer_*_"$(dpkg --print-architecture)".deb)"
KIOSK_DEB="$deb" bash kiosk/install.sh --check
```

After a successful check, run `sudo KIOSK_DEB="$deb" bash kiosk/install.sh`
in the same shell. This skips the release download and checksum lookup.
The installer still uses apt to install required packages. For a desktop
use only the `apt install` step above with the path to the local package.

### Installer options

Use `bash install.sh --help` for a summary. Only the dedicated installer
uses these options.

| Option for `install.sh` | Effect |
| --- | --- |
| `KIOSK_PANEL_PORT=443` | Request a second HTTPS port (1–65535, no leading zeros). Leave unset to keep a detected legacy port |
| `KIOSK_SETUP=hotspot` | How a phone gives the kiosk its Wi-Fi: `auto`, `bluetooth`, `hotspot` or `off`. See [below](#give-the-kiosk-a-network) |
| `KIOSK_VERSION` | Specify a native release version without the leading `v`. An installer in the Service Timer source tree otherwise prefers the project version. A standalone download looks up the latest stable release |
| `KIOSK_STAGE_IMAGE=1` | Prepare a disk image. See [below](#prepare-a-disk-image) |

Put the option before `bash`, for example `sudo KIOSK_PANEL_PORT=443 bash install.sh`.
The installer writes the port and network choices to `/etc/default/service-timer`
only when it creates the file. On a later run it keeps the file, even if you
pass different options. Edit the file to change those settings.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SERVICE_TIMER_PORTS` | `8443` | Up to four comma-separated ports, for example `8443,443`. Keep 8443 first for phone setup |
| `SERVICE_TIMER_SETUP` | `auto` | How a phone gives the kiosk its Wi-Fi: `auto` (Bluetooth, or else a hotspot), `bluetooth`, `hotspot` or `off` |
| `KIOSK_PCO_API_KEY` | — | Legacy fallback when no Planning Center sign-in is available. Remove this setting after verifying the new connection |

Restart with `sudo systemctl restart service-timer-kiosk` between services.
If you add your first port below 1024 or remove your last one, rerun the
installer with the same version to update the systemd permission for low
ports. Keep port 3001 free for signing in on this computer.

Check the journal for **is ready on port**. The kiosk announces the first
port it could open. If all are busy, it requests a free port from the OS.
Scan the current QR code to get the right address.

## 2. Sign in

You need internet to connect Planning Center and load a plan. Use an account
that can read Services at the intended church. Create a **separate kiosk
administrator** with a username and a password of at least eight characters
and at most 72 UTF-8 bytes. Save these for use without internet.

Choose one setup path.

- **Phone** — Join the kiosk's network. If the kiosk is offline, [get it
  connected](#give-the-kiosk-a-network) first. On a fresh phone **Continue
  local only** takes you to the kiosk list. Select **Scan kiosk QR** in Service
  Timer. Scan the screen and tap **Create account** after entering the new
  credentials. If the code expires, scan the current one. Finish the Planning
  Center sign-in on the phone. Check the church on the kiosk.
- **Keyboard and mouse** — Choose **Sign In on This Computer**. Enter the
  username, password and confirmation and choose **Continue**. Select
  **Sign In with Planning Center** and finish in the browser. If you chose
  **Not Now**, return through **Settings › Planning Center**.

For another phone, use [symbol pairing](ACCOUNTS.md#pairing). During a service
use **Settings › Phones and displays › Show Code on Screens** to show a QR
code for one minute without disturbing the timer.

## 3. Choose a service

On Linux, selecting a plan in **Choose a service** loads it immediately on
all screens. To find that picker later, press Escape or move the mouse, then
choose **Settings › Services › Add from Planning Center**. Choose **Load** for
a saved service. Wait for **Paused** and check the first item on the TV.

On the phone, [review the plan and load it](OPERATIONS.md#before-people-arrive).
Only a loaded service can run without internet. Leave the local network up
for controllers and TVs.

## Move an older kiosk to this version

Schedule the migration between services. Confirm the OS and architecture
above. Keep a protected backup of the old state and certificate for this
computer. Use the old kiosk's update page if it offers the native release,
or run the dedicated installer above.

- The installer reuses `/var/lib/kiosk` and moves the old Caddy certificate
  and key into its `tls/` folder when available. Check your existing phone,
  accounts, saved services and Planning Center connection after the update.
- The installer requests 8443 and the old port if detected. Check the actual
  listeners. The web panel is gone. Use **Settings** on the kiosk, the phone
  app or a Mac or Windows remote.
- It disables the old kiosk units and the display manager. It also disables
  Caddy if it recognizes the old kiosk proxy. It removes the old Chromium
  profile and the old app under `/opt/kiosk` when detected. Leave packages
  used by other software installed. Manage any existing Tailscale installation
  separately.

## Give the kiosk a network

Use Ethernet if available. On a desktop, use the system's Wi-Fi settings.
On a dedicated kiosk, phone Wi-Fi setup needs an available adapter managed
by NetworkManager. If the installer says NetworkManager does not run the
Wi-Fi, use a cable or configure the network with the system's own tools.

If the dedicated kiosk starts offline, allow about 30 seconds after app
startup. If the network drops later, allow about a minute. Losing internet
while the local network still works does not trigger setup.

- **One code with Bluetooth** — Enable Bluetooth on the phone. In Service
  Timer choose **Scan kiosk QR** and scan the kiosk. Grant the app Bluetooth
  access. Cancel any system Bluetooth pairing prompt.
- **Two codes with a hotspot** — Use the phone camera to scan the first code
  and join the temporary Wi-Fi. Stay connected without internet. In Service
  Timer scan the second code.

**For either method** — Choose the venue network and enter its Wi-Fi
password. After a hotspot closes, open the phone's Wi-Fi settings and
join that same venue network. Return to the app and choose **Continue**
once **The kiosk is connected** appears. If joining fails and the kiosk's
Wi-Fi reappears, rejoin it to retry.

In `auto` mode the kiosk tries Bluetooth first. A phone with Bluetooth off
does not force an available kiosk radio to switch to a hotspot. Use
[`SERVICE_TIMER_SETUP`](#installer-options) to choose a method in advance.
For a connected kiosk, use **Settings › This computer › Wi-Fi › Look for
Networks** where available. Changing networks can disconnect controllers.

### Set up without a screen

A new dedicated kiosk accepts nearby setup for 15 minutes after app startup.
Simply finding it on the building network is insufficient. Stand beside the
kiosk and choose **Set up a kiosk without a screen** in Service Timer.

- Use Bluetooth if available. If the kiosk is already on Ethernet, choose
  **Keep this network**.
- For an offline kiosk using a hotspot, join **Service Timer XXXX** in the
  phone's Wi-Fi settings first. Return to the app and search again. Create
  the administrator before choosing the venue network.
- If the window closed on an unconfigured kiosk, restart it when safe.
  For an existing kiosk use a previously paired phone and, if asked, a
  kiosk administrator account. See [nearby setup rules](NETWORK-SETUP.md#a-kiosk-without-a-screen).

If neither method is available, connect a temporary screen. Also use a
screen to pair a desktop remote or [enroll the first following TV](TV.md#follow-another-kiosk)
before removing the local display. Unlike the [NixOS module](PLATFORMS.md#nixos),
the dedicated session checks for a newly connected display and restarts
the app to use it. Sign back in after the restart.

## Prepare a disk image

On a fresh system, run the installer with `KIOSK_STAGE_IMAGE=1`. It installs
the packages and enables the kiosk for the next boot. Shut down and copy the disk. Each copy makes its
own certificate at its first start. Never copy the disk of a kiosk that was
already used. Every copy would have the same identity.

Remove accounts, network settings and the machine ID of the base system with its
own imaging tools. The installer does not do that.

## When something is wrong

Start with [phone, account and timer troubleshooting](TROUBLESHOOTING.md).
For the **dedicated Linux installer**, run these locally.

```bash
service-timer-status
systemctl status service-timer-kiosk --no-pager
journalctl -b -u service-timer-kiosk --no-pager -n 60
```

`service-timer-status` checks systemd and reads the public setup status on
loopback without signing in. It ignores certificate trust for this local
reachability check. It cannot verify identity, LAN access, the display or
Planning Center. Check those separately. Exit 0 means the service is active
and returns setup status. Exit 1 indicates a failed check and 2 a usage error.

| Symptom | Next check |
| --- | --- |
| Service active but no local reply | Allow startup to finish. Find **is ready on port** in the journal and retry with the reported port, for example `service-timer-status 9443`. Look for **Port … is not available**. |
| No picture | Check TV input, power and cable. If the journal says **No screen found**, the session started without a local screen after about ten seconds. It checks again every five seconds. Look for **A screen was connected.** |
| No Wi-Fi choices | Run `nmcli -t -f TYPE,STATE device status`. An unmanaged or unavailable Wi-Fi device cannot be used for phone setup. |
| Another sign-in is open | Cancel the earlier attempt on that computer. The browser callback needs `127.0.0.1:3001` briefly. |
| No browser opens | Use phone sign-in. The dedicated installer tries to install a browser if needed, but installation can continue without one. |
| An update stopped | Read `journalctl -b -u 'service-timer-update@*'` and check `service-timer --version` and `service-timer-status` before retrying. |

## Restore the login screen

Only do this if the computer previously had a login manager. Use the name
printed during installation in place of `gdm3` (for example `lightdm` or
`sddm`). Run from a text console or SSH between services.

```bash
sudo systemctl disable --now service-timer-kiosk && sudo systemctl enable --now gdm3
```
