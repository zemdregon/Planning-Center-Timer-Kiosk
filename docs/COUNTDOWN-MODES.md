# Countdown modes

The kiosk has two manual countdown modes, and can also follow the schedule by itself. The logic is in `server/timer.js`.

- Full item length: each item's countdown starts at its actual transition with the full planned length. Pausing freezes the countdown. Explicit adjustments and custom durations are available.
- End item on time: select a published Planning Center service time. The current item's deadline is the selected service start plus the cumulative planned lengths through that item, with pre-service time subtracted and excluded items skipped. Starting early gives more time; starting late gives less. A missed deadline becomes overtime and does not auto-advance the operator's selected item. Pausing freezes the display; resuming recomputes against the same absolute deadline. Manual navigation uses the destination's planned deadline. Duration overrides require explicitly switching to full item length.
- Automatic scheduled playback remains a separate action that follows the absolute clock and advances timed items.

This behavior follows Planning Center Services LIVE's Full Item Length and End Item on Time settings. Planning Center also offers an End Service on Time display that counts to the overall service end; the kiosk's schedule-aligned item countdown preserves the planned item deadlines without changing automatically in manual operation.

References: https://help.planningcenter.com/en/139479-what-is-services-live-.html and https://www.planningcenter.com/blog/live-3

## Undo and the next service

Undo restores the last playback or display change, including after a restart.
In Full item length, undoing a pause, reset or move to another item resumes
the time left on the original item, including overtime. Undoing a cue or
display setting leaves playback running. End item on time keeps the published
deadline, and automatic playback rejoins the item scheduled for the current
time. If you undo switching to automatic playback, any time it spent on the
original item still counts. History counts only the time each item actually ran.

Showing the idle screen ends the run and clears its cues, custom durations
and undo. The warning threshold and **Show the next item** setting stay with
the kiosk for the next service.

## Remote protocol

Send the timer revision you saw with each command, including `POST /api/deselect`.
On a 409 conflict, read the timer again and check the current item before retrying.
Clearing the screens while a plan is loading cancels that load, even if the
screens were idle. Cancelled loads do not appear in the run history.

GET /api/timer reports capabilities.timingModes=1, timingMode=duration or schedule, planTimeId, revision, index, now, deadline and remaining. The existing schedule field indicates active automatic playback, not the manually advancing schedule-aligned mode. In a running timer or display snapshot, `remaining` is `deadline - now` in milliseconds, negative in overtime. Pausing or holding freezes it and clears `deadline`. A client should continue displaying the server-provided deadline (or frozen remaining) and must not implement an independent clock schedule.

POST /api/timer with action=timingMode, mode=duration or schedule, optional timeId (required if there is no selected service time for schedule mode), current revision and indexAtClick changes the shared mode. The revision is updated and persisted. Switching to schedule reanchors the active item. Switching back to duration subtracts actual running time already spent on the active item. The kiosk rejects explicit duration overrides while schedule-aligned.

Every kiosk screen, remote and watch shows the selected mode and uses the kiosk's deadline.

## Verification

`test/timer.test.js` and `test/production-suite.test.js` cover early, on-time and late starts, missed deadlines, deliberate backward/forward navigation, pauses/resumes, exclusion and pre-service mapping, mode switching, hold/release, restart, service replacement and automatic follow.
