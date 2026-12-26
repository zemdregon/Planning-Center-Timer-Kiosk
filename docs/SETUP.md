# Set up a Linux kiosk

This guide turns a Raspberry Pi, a mini PC or any other computer with a TV into
a Service Timer kiosk. For NixOS, Windows, macOS and TVs, see
[PLATFORMS.md](PLATFORMS.md). Pairing and sign-in are the same everywhere.

> [!IMPORTANT]
> Use the installer and package from the same native build. Older releases
> such as 2026.8.4 and 2026.8.5-beta.2 use a web panel and have no standalone
> `install.sh`. If the latest release has no native package, use a
> [local build](#use-a-local-package) or wait for a native release.

## Display language

The Linux app, its browser sign-in page and command-line help use the language
set at startup. To try Spanish on the desktop, run
`LANGUAGE=es service-timer --windowed`. The first nonempty setting in
`LANGUAGE`, `LC_ALL`, `LC_MESSAGES` and `LANG` applies. Regional variants such
as `es_MX.UTF-8` work. The default is English. Translations live in
`linux/src/i18n.rs` and [the shared display](DEVELOPMENT.md#languages).

## What you need

| System | Oldest version | Computers |
| --- | --- | --- |
| Ubuntu | 24.04 | 64-bit PC (amd64) or ARM (arm64) |
| Debian | 13 | 64-bit PC or ARM |
| Raspberry Pi OS, 64-bit | the version based on Debian 13 | Raspberry Pi 3 or newer |

The app needs GTK 4.14 and libadwaita 1.5, which older versions do not have. A
32-bit system does not work.

## 1. Install

**A computer that is only a kiosk.** Run the installer from a text console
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
without sudo. Include any
[installer options](#installer-options) you intend to use.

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

**A normal desktop computer.** Download the `.deb` package from the
[releases page](https://github.com/Paperboypaddy/Planning-Center-Timer-Kiosk/releases)
and install it. **Service Timer** then appears with your other apps.

```bash
sudo apt install ./service-timer_*.deb
```

### Use a local package

If you already have the native `.deb`, use the matching source tree and
a trusted package for this computer. Put just that package in `out/`.
From the repository root on the dedicated kiosk, run the check first.

```bash
deb="$(echo out/service-timer_*_"$(dpkg --print-architecture)".deb)"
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
| `KIOSK_VERSION` | Specify a native release version without the leading `v`. A script run from the source tree otherwise prefers its own version |
| `KIOSK_STAGE_IMAGE=1` | Prepare a disk image. See [below](#prepare-a-disk-image) |

Put the option before `bash`, for example `sudo KIOSK_PANEL_PORT=443 bash install.sh`.
Before it installs anything, the installer checks the download against the
release's checksum and checks the package name, version and architecture.

The installer writes the port and network choices to `/etc/default/service-timer`
only when it creates the file. On a later run it keeps the file, even if you
pass different options. Edit the file to change those settings.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SERVICE_TIMER_PORTS` | `8443` | Up to four comma-separated ports, for example `8443,443`. Keep 8443 first for phone setup |
| `SERVICE_TIMER_SETUP` | `auto` | How a phone gives the kiosk its Wi-Fi: `auto` (Bluetooth, or else a hotspot), `bluetooth`, `hotspot` or `off` |
| `KIOSK_PCO_API_KEY` | — | Only from an older setup. Used until someone signs in to Planning Center |

Restart with `sudo systemctl restart service-timer-kiosk` between services.
If you add your first port below 1024 or remove your last one, rerun the
installer with the
same version to update the systemd permission for low ports. Keep port 3001
free for signing in on this computer.

Check the journal for **is ready on port**. The kiosk announces the first
port it could open. If all are busy, it requests a free port from the OS.
Use the address on the screen in that case.

## 2. Sign in

The kiosk screen shows a code.

**With a phone:** Install Service Timer on an iPhone or Android phone and join
the kiosk's network. (If the kiosk has no network yet, [the phone can choose
one](#give-the-kiosk-a-network).) Choose **Scan kiosk QR** in the app and scan the screen.
Check the address that the app shows, and continue.
Create the administrator with a password of at least eight characters.
Then tap **Sign in to Planning Center**. A code works for three minutes,
and the screen shows a new one when it expires.

**On the kiosk:** Connect a keyboard and mouse. Choose **Sign In on This
Computer**. Create the administrator, sign in to Planning Center in the browser
that opens, and choose a service.

Use a Planning Center account that can see Services. The kiosk only reads
services. It never sees your password. It keeps the sign-in on this computer,
in a file that only the kiosk's own account can read.

More phones pair by matching five symbols with the kiosk screen. To show the
code again, open **Settings › Phones and displays**.

## 3. Choose a service

On the phone, tap **Choose service**. On the kiosk, press Escape or move the
mouse, then open **Settings › Services**. A loaded service keeps running without
internet. Phones still need the local network.

### Turn the TV on before a service

With HDMI-CEC, open **Settings › This computer › TV over HDMI** and turn on
**Turn the TV on before a service**. Choose 0 to 600 minutes before the next
service or rehearsal. Zero means at the start.

The kiosk checks saved plans in Planning Center every five minutes. Adding or
removing a plan takes effect on the next check of the clock, usually within
30 seconds. If the TV command fails, the kiosk tries again until one minute
after the start. Each distinct start time gets one successful command.
If the lead times overlap, the kiosk still sends a separate command at the
chosen lead time for each start.

### Schedule a restart

On a dedicated kiosk, go to **Settings › This computer › Restart schedule**.
Use `04:00` for a daily restart at 4 am local time, or enter a five-field cron
schedule. Leave it blank to disable restarts. The schedule works even while
the kiosk is waiting for Planning Center. The kiosk uses the computer's time
zone. If the same time occurs twice, it restarts only at the first occurrence.
If the clock skips that time, it waits for the next scheduled restart.

If the day of the month or the weekday starts with a wildcard, both fields
must match. For example, `0 6 */2 * MON` restarts at 6 am on Mondays with an
odd date. With two explicit fields, either matches. For example,
`0 6 1 * MON` restarts on the first of each month and every Monday.

### Change settings from a paired app

An administrator can send a JSON object to `POST /api/settings` with just the
fields to change. Use JSON booleans for `tvAutoOn` and `updatePrereleases`,
a whole number of minutes for `tvLeadMinutes`, and a time or cron string for
`rebootCron`. Send `null` for `rebootCron` to disable restarts. An invalid
value returns HTTP 400 and leaves all settings unchanged.

## Optional single controller

In **Settings › Accounts**, enable **One controller at a time**. **Timer**
and **Services** show who has control even before a service is loaded.
Choose **Take control** to load or run a service. Choose **Release control**
to hand it over. If another device still holds control, the kiosk asks for
confirmation before releasing it. Taking control is a separate step.

Keep Settings open while controlling the timer from the kiosk. Closing
Settings stops timer polling. See [One controller at a time](ACCOUNTS.md#one-controller-at-a-time)
for the timeout and the emergency controls that remain available.

## Optional ProPresenter cues

1. Open **Settings › ProPresenter** and choose **Set up…**. Enter the private
   IPv4 address and port from ProPresenter's network settings. Use a trusted
   network because these messages travel without encryption.
2. With a service loaded, choose **Add cue…**. Pick an item and when to act.
   Choose a macro, a stage message or a ProPresenter timer. For **Start timer**
   or **Stop timer**, enter the timer ID from ProPresenter. These actions leave
   the kiosk countdown alone. Unmatched cues stay available for editing.
3. During rehearsal, choose **Send now…** to test a saved cue. Confirming runs
   the action immediately, even when automatic cues are off.
4. Choose **Turn on** for the current service. The **Timer** page also shows the
   next timed cue, reports problems and lets you **Turn off** automatic cues.
   After editing settings or loading a service, turn them on again when ready.

See [ProPresenter cues](CUES-PLAN.md) for timing and emergency hold behavior.

## Check for updates

In **Settings**, choose **Check for Updates**. With **Offer beta versions**
on, the kiosk checks the 20 most recent releases and offers the highest
compatible version number, including stable versions. A dedicated kiosk
checks again when you confirm the installation. If a different version is
available by then, check again and review the new offer.

## Move an older kiosk to this version

Releases up to 2026.8.5-beta.2 used a web server and a Chromium window. To move, install
the update from the kiosk's own update page, or run `install.sh` as above. The
system must be one of the versions in the table. If it is older, the installer
stops before it changes anything.

- Accounts, saved services, the Planning Center sign-in, paired phones and TVs
  all stay. The certificate moves to the new app, so no phone has to pair again.
  If the installer reports an incomplete certificate or key, restore the original
  pair in the folder it names and run the installer again.
- The kiosk still answers on its old port, and now also on 8443.
- The web panel is gone. Use the kiosk's own **Settings**, a phone, or the
  remote control app for Windows or Mac.
- The installer turns off the old services, Caddy and LightDM. It does not
  uninstall their packages. If nothing else uses them:

```bash
sudo apt purge caddy nodejs lightdm matchbox-window-manager unclutter
```

- The installer no longer sets up Tailscale. An existing Tailscale keeps working.

## Give the kiosk a network

An Ethernet cable is the simplest way. For Wi-Fi, a phone can choose the network,
at the first setup and whenever the network goes away. The kiosk waits 30 seconds
after its start, or a minute later on, and then shows a code.

**With Bluetooth.** Turn Bluetooth on in the phone. Scan the code in Service
Timer and choose the network.

**Without Bluetooth,** the kiosk opens its own Wi-Fi and shows two codes:

1. Scan the first code with the phone's camera to join the kiosk.
2. Stay connected without internet. Scan the second code in Service Timer and
   choose the network. The phone goes back to its own Wi-Fi.

If the network does not work, the code comes back. If the old network returns,
the kiosk uses it again and the code goes away. A timer keeps running all the
time, with a small code below it.

**Look for Networks** in the kiosk settings shares an ongoing scan with
phones. If the kiosk is joining Wi-Fi, a new scan waits for the join to finish.

Anyone who can read the screen can choose the network of a kiosk that has none.
They cannot see or change anything else.

**A kiosk without a screen.** Choose **Set up a kiosk without a screen** in
Service Timer and stand near the kiosk. A new kiosk needs no code for 15 minutes
after it starts. Later, turn it off and on, or sign in with a kiosk
administrator's username and password.

This needs NetworkManager for the Wi-Fi, which Raspberry Pi OS and Ubuntu Desktop
have. Ubuntu Server uses something else. The installer says so and changes
nothing: set up the Wi-Fi there, or use a cable. To choose Bluetooth or the
hotspot only, or neither, change `SERVICE_TIMER_SETUP` in
`/etc/default/service-timer` to `bluetooth`, `hotspot` or `off`.

On a kiosk without its own screen, the timer and TV status show a connected
screen only while at least one [following TV](TV.md#follow-another-kiosk) has
checked in within the last ten seconds. The countdown keeps running while
the TVs sleep. HDMI power status is separate.

## Prepare a disk image

On a fresh system, run the installer with `KIOSK_STAGE_IMAGE=1`. It installs
everything and starts nothing. Shut down and copy the disk. Each copy makes its
own certificate at its first start. Never copy the disk of a kiosk that was
already used: every copy would have the same identity.

Remove accounts, network settings and the machine ID of the base system with its
own imaging tools. The installer does not do that.

## When something is wrong

See what the kiosk says:

```bash
journalctl -b -u service-timer-kiosk
```

| Problem | What to check |
| --- | --- |
| A phone does not find the kiosk | Both must be on the same network. Guest Wi-Fi often keeps devices apart |
| The screen stays black | `systemctl status service-timer-kiosk`. The kiosk needs a TV that is on when it starts |
| "Another sign-in is open" | Close other Service Timer windows on this computer. Sign-in needs port 3001 for a moment |
| No browser opens for sign-in | Install one, for example `sudo apt install chromium`, or sign in with a phone |
| Planning Center asks for sign-in again | Someone disconnected it, or the kiosk was off for months. Sign in again |
| An update stopped | `journalctl -u 'service-timer-update@*'`. The installed version keeps working |
| The kiosk cannot load `config.json` or its administrator | Restore a valid settings file from a private backup, then restart the kiosk. A damaged file stays in place so you can repair it. |
| The kiosk cannot load its identity | Restore the original certificate and key together in `/var/lib/kiosk/tls` as regular files owned by `kiosk`. Service Timer makes saved settings and key files private on startup. |

## Restore the login screen

Only do this if the computer previously had a login manager. Use the name
printed during installation in place of `gdm3` (for example `lightdm` or
`sddm`). Run from a text console or SSH between services.

```bash
sudo systemctl disable --now service-timer-kiosk && sudo systemctl enable --now gdm3
```
