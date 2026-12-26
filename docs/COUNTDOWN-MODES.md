# Countdown modes

The kiosk has two manual countdown modes, and can also follow the schedule by itself. The logic is in `server/timer.js`.

- Full item length: each item's countdown starts at its actual transition with the full planned length. Pausing freezes the countdown. Explicit adjustments and custom durations are available.
- End item on time: select a published Planning Center service time. The current item's deadline is the selected service start plus the cumulative planned lengths through that item, with pre-service time subtracted and excluded items skipped. Starting early gives more time; starting late gives less. A missed deadline becomes overtime and does not auto-advance the operator's selected item. Pausing freezes the display; resuming recomputes against the same absolute deadline. Manual navigation uses the destination's planned deadline. Duration overrides require explicitly switching to full item length.
- Automatic scheduled playback remains a separate action that follows the absolute clock and advances timed items.

This behavior follows Planning Center Services LIVE's Full Item Length and End Item on Time settings. Planning Center also offers an End Service on Time display that counts to the overall service end; the kiosk's schedule-aligned item countdown preserves the planned item deadlines without changing automatically in manual operation.

References: https://help.planningcenter.com/en/139479-what-is-services-live-.html and https://www.planningcenter.com/blog/live-3

## Sleep and clock corrections

Full item length counts elapsed time, including sleep. Correcting the kiosk clock
while the app is running keeps that countdown on track. End item on time and
automatic playback still follow the published times. An automatic service can
therefore move to an earlier or later item. Pauses and emergency holds stay frozen.

The kiosk saves a corrected deadline without logging an operator action or
changing the revision. A headless Linux kiosk also checks its clock on each
scheduler tick while all screens are offline. If storage is unavailable it keeps
counting in memory and retries on the next timer update after five seconds. After a restart only
the saved clock times are available. The kiosk counts time away using the wall
clock, treating a restart before the last saved command as zero time away.

## After a restart

The kiosk reads the last committed timer and ignores unfinished temporary writes.
It can rebuild the selected items offline from the saved service order and item
positions, or from the automatic schedule. A damaged undo record or history
checkpoint does not prevent playback. A screen can still show the timer if its
saved name, warning, or cue is unreadable. A manual countdown whose published time
is missing switches to Full item length and keeps its current countdown.

If the file is incomplete or the selection cannot be recovered, the kiosk starts
idle. Starting the app leaves the file in place. Load the plan again to replace it.

## Remote protocol

GET /api/timer reports capabilities.timingModes=1, timingMode=duration or schedule, planTimeId, revision, index, now, deadline and remaining. The existing schedule field indicates active automatic playback, not the manually advancing schedule-aligned mode. A client should continue displaying the server-provided deadline (or frozen remaining) and must not implement an independent clock schedule.

POST /api/timer with action=timingMode, mode=duration or schedule, optional timeId (required if there is no selected service time for schedule mode), current revision and indexAtClick changes the shared mode. The revision is updated and persisted. Switching to schedule reanchors the active item. Switching back to duration subtracts actual running time already spent on the active item. The kiosk rejects explicit duration overrides while schedule-aligned.

Every kiosk screen, remote and watch shows the selected mode and uses the kiosk's deadline.

## Verification

`test/timer.test.js` and `test/production-suite.test.js` cover early, on-time and late starts, missed deadlines, deliberate backward/forward navigation, pauses/resumes, exclusion and pre-service mapping, mode switching, hold/release, restart, service replacement and automatic follow.
