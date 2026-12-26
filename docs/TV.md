# Service Timer on a TV

The Apple TV app (tvOS 16 or later) and the Android TV app (Android 8 or later)
can work in two ways:

- **As a kiosk.** The TV runs the timer itself. No computer is needed. This is how
  the app starts.
- **Following another kiosk.** The TV shows the timer of a kiosk on a computer.

Press OK or Select once to show **Settings**, and again to open it. To build the
apps, see [DEVELOPMENT.md](DEVELOPMENT.md).

## Use the TV as a kiosk

1. Connect the TV and the phone to the same network. The TV uses its own network
   settings.
2. Open the app on the TV. In Service Timer on the phone, choose **Scan kiosk QR**
   and scan the TV. Create the administrator. The first phone does not have to
   compare symbols, because the code already identifies the TV.
3. Planning Center sign-in opens on the phone by itself. The TV keeps the
   sign-in. The phone only passes on a one-time code. See
   [ACCOUNTS.md](ACCOUNTS.md).
4. [Import and review the plan](OPERATIONS.md#before-people-arrive) on the
   phone. Choose **Load on TV** and check the first item on the screen.

More phones pair by matching five symbols with the TV. The timer, holds, cues,
history and accounts work as on every other kiosk.

- **Leave the Apple TV app on the screen during a service.** It answers phones only
  while it is open. The Android TV app keeps answering in the background.
- Apple TV keeps the timer's files in a cache that tvOS may empty when storage is
  low. Accounts and the Planning Center sign-in are in the keychain and stay.

## Follow another kiosk

Set this up **between services**. Choosing an external kiosk stops the TV's
own host. To control the service, connect your phone to the computer that
will run it.

1. On that computer, or as an administrator in a Mac or Windows remote,
   open **Phones and displays**. Under **TV displays** choose **Add…**.
   Name this screen by location and create the code. Keep the **Address**,
   **Fingerprint** and **Setup code** visible. The code works once within
   five minutes.
2. On the TV choose **Settings › Connect external kiosk**. Enter the whole
   HTTPS address including its port. **Find servers** can fill in the
   address. Confirm it is the intended kiosk.
3. Enter the 64-character fingerprint shown by that kiosk and the one-time
   code. Select **Connect**. The TV checks the certificate before sending
   the code. Use a separate code for each TV.
4. Check that this display appears **Online** and shows the host's current
   item. Pair phones at the host screen. A TV following a Linux host can
   also show the five symbols.

The TV shows the current item and countdown, the next item, holds, overtime and
stage cues. If it hears nothing from the kiosk for about ten seconds, it hides the
countdown and says that the connection is lost.

A TV that follows a kiosk can only show the timer. It cannot control it, and it
cannot read accounts, history or the Planning Center sign-in. The kiosk stores
only a hash of the TV's credential. One kiosk can have 20 such TVs.

To retire a TV, choose **Remove** for that display under **Phones and displays**
on the host. On the TV choose **Settings › Forget display**. To run the TV
independently again, select **Use TV as kiosk** on the connection screen.
For connection errors, see [TV troubleshooting](TROUBLESHOOTING.md#a-second-tv-stops-following).
