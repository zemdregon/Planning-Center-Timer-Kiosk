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
