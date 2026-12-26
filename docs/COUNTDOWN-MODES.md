# Countdown modes

The kiosk has two manual countdown modes, and can also follow the schedule by itself. The logic is in `server/timer.js`.

- Full item length: each item's countdown starts at its actual transition with the full planned length. Pausing freezes the countdown. Explicit adjustments and custom durations are available.
- End item on time: select a published Planning Center service time. The current item's deadline is the selected service start plus the cumulative planned lengths through that item, with pre-service time subtracted and excluded items skipped. Starting early gives more time; starting late gives less. A missed deadline becomes overtime and does not auto-advance the operator's selected item. Pausing freezes the display; resuming recomputes against the same absolute deadline. Manual navigation uses the destination's planned deadline. Duration overrides require explicitly switching to full item length.
- Automatic scheduled playback remains a separate action that follows the absolute clock and advances timed items.

This behavior follows Planning Center Services LIVE's Full Item Length and End Item on Time settings. Planning Center also offers an End Service on Time display that counts to the overall service end; the kiosk's schedule-aligned item countdown preserves the planned item deadlines without changing automatically in manual operation.

References: https://help.planningcenter.com/en/139479-what-is-services-live-.html and https://www.planningcenter.com/blog/live-3

## Choosing a service time

When you load a plan, the kiosk suggests the most recently started service
that is still in progress. Otherwise it looks for the next service whose
pre-service items have begun, then the closest published start. It uses the
offsets in Planning Center's times, so two starts at the same local hour
when the clocks go back are distinct. Excluded items do not count, and the
kiosk skips times with no timed items. Post-service items do not extend a
service. You can still choose a different time.

On Windows and Mac, the countdown menu includes the local date and UTC
offset. For example, in New York the first 1:30 AM when clocks go back has
offset −04:00 and the second has offset −05:00.

Before automatic playback begins, the kiosk says **Pre-service starts in**
when it is counting down to the warmup. An emergency hold leaves automatic
playback and pauses on the current item. The service order keeps its planned
start times. Release the hold and press **Start** to resume manually, or
choose **Follow scheduled time** again to catch up.

In **End item on time**, choosing the same time again while paused keeps
the display frozen. The estimated finish uses the deadline you would get
by resuming now. A pause before the deadline therefore does not add delay
to the estimate. Time past the deadline counts as overtime.

If you join automatic playback partway through an item and then switch
to **Full item length**, only time actually played on that item comes
off its length. This includes any time you spent playing the same item
manually immediately before joining. Pauses and holds do not count.

When you advance manually from a running service to a post-service item,
the finish time stays at that transition. Walkout music can continue
without changing how early or late you finished. Returning to the service
order before the walkout restores the running estimate.

## How history measures a service

Planned lengths in history reflect the service order in use. A plan loaded
in **Full item length** includes every row. The suggested time alone does
not remove any of them. Choosing a service time applies its exclusions,
which remain in effect if you switch back to **Full item length**.

In automatic playback the kiosk credits each timed item from the point you join,
including time that passes between commands. Untimed notes and excluded
items receive no scheduled time. Overtime belongs to the last timed item
even when the service order ends with notes.

## Remote protocol

GET /api/timer reports capabilities.timingModes=1, timingMode=duration or schedule, planTimeId, revision, index, now, deadline and remaining. The existing schedule field indicates active automatic playback, not the manually advancing schedule-aligned mode. A client should continue displaying the server-provided deadline (or frozen remaining) and must not implement an independent clock schedule.

POST /api/timer with action=timingMode, mode=duration or schedule, optional timeId (required if there is no selected service time for schedule mode), current revision and indexAtClick changes the shared mode. The revision is updated and persisted. Switching to schedule reanchors the active item. Switching back to duration subtracts actual running time already spent on the active item. The kiosk rejects explicit duration overrides while schedule-aligned.

Every kiosk screen, remote and watch shows the selected mode and uses the kiosk's deadline.

## Verification

`test/timer.test.js` and `test/production-suite.test.js` cover early, on-time and late starts, missed deadlines, deliberate backward/forward navigation, pauses/resumes, exclusion and pre-service mapping, mode switching, hold/release, restart, service replacement and automatic follow.
