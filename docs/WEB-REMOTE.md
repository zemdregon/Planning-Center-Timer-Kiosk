# Browser remote

The remote runs on the operator's computer. It connects to one configured
kiosk over HTTPS using the same network API as the phone. Native kiosks
still serve only their APIs. There is no web server to enable on the kiosk.

## Identify the kiosk

Use the address and SHA-256 certificate fingerprint from the kiosk screen.
In the pairing QR link, these are the decoded `address` and `id` fields
(see [Pairing](ACCOUNTS.md#pairing)). Read the code locally. The remote accepts
the base64 id or the 64 hexadecimal digits, with or without colons.
Keep only those two fields. Never paste a setup link or a setup token into
a command.

The remote checks the certificate on every connection before sending a
request. If it changes, check the address and read the identity again from
the intended kiosk. Installing a system-wide certificate is unnecessary.

## Session and connection

Use the remote on a trusted computer. Its listener binds to a random port on
`127.0.0.1`. Sign in with an existing kiosk account in each tab. The kiosk
cookie stays in the local Node process. Reloading the page loses that tab's
sign-in. Sign out before closing the tab so the kiosk can end the session.

The remote reads the timer once a second. It counts down between updates
using the kiosk's deadline. During an interruption it keeps the last snapshot,
blocks controls and retries reads with delays up to 15 seconds. A certificate
mismatch stops automatic retries. A kiosk restart or expired session may
require signing in again.

Each change carries the timer revision and item you saw. The remote never
queues changes for later or repeats a command after a lost reply. Check the
current item and time after reconnecting before deciding whether to try again.

## Sample kiosk

The sample runs the same JavaScript host with synthetic plans and temporary
accounts. Use the operator to change playback or the viewer to watch. Restart
the process to discard the sample session.
