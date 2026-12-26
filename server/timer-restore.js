'use strict';

const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const validMs = value => Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
const nonnegative = value => validMs(value) && value >= 0;
const validId = id => typeof id === 'string' ? id.trim().length > 0 : Number.isSafeInteger(id);
const hasTotals = entry => nonnegative(entry?.plannedSeconds) && nonnegative(entry.actualMs);
const validItems = items => Array.isArray(items) && items.length > 0 && items.every(item =>
  typeof item?.title === 'string' && nonnegative(item.seconds) && validMs(item.seconds * 1000) &&
  (item.excluded == null || Array.isArray(item.excluded)));

// Drop invalid optional fields that would prevent typed native clients
// from decoding an otherwise usable snapshot.
function preferences(fields) {
  if (!Number.isInteger(fields.warning) || fields.warning < 0 || fields.warning > 3600) delete fields.warning;
  if (typeof fields.showNext !== 'boolean') delete fields.showNext;
  if (!['duration', 'schedule'].includes(fields.preferredTimingMode)) delete fields.preferredTimingMode;
}

// Validate both the current selection and the one an undo would put back on
// screen. Never guess an item from a title, which can occur more than once.
function playback(fields, planClock) {
  if (!isRecord(fields)) return false;
  preferences(fields);
  if (typeof fields.name !== 'string') delete fields.name;
  if (fields.hold && !isRecord(fields.hold)) fields.hold = {};
  if (fields.deadline != null && !validMs(fields.remaining)) delete fields.remaining;
  if (fields.timingMode !== 'schedule' && fields.starts != null) delete fields.starts;
  const { order, itemSlots, index } = fields;
  if (order != null && !validItems(order)) return false;
  fields.times = Array.isArray(fields.times) ? fields.times.filter(time =>
    validId(time?.id) && typeof time.startsAt === 'string' && Number.isFinite(Date.parse(time.startsAt))) : [];
  if (fields.cue && typeof fields.cue.text !== 'string') delete fields.cue;

  if (fields.schedule && !fields.hold) {
    // Automatic playback only needs the original order and published start.
    const clock = planClock(fields, fields.schedule);
    if (!clock) return false;
    fields.planTimeId = fields.schedule;
    Object.assign(fields, clock);
    return true;
  }

  if (itemSlots != null) {
    if (!order || !Array.isArray(itemSlots) || !itemSlots.length ||
        !itemSlots.every((slot, i) => Number.isInteger(slot) && order[slot] &&
          (!i || slot > itemSlots[i - 1]))) return false;
    // A damaged copy of the selected items can be rebuilt from the plan.
    fields.items = itemSlots.map(slot => order[slot]);
  }
  if (!validItems(fields.items) || !Number.isInteger(index) || index < -1 || index >= fields.items.length) return false;
  if (fields.hold) {
    fields.schedule = null;
    fields.deadline = null;
  }
  if (fields.deadline == null) fields.itemRunStartedAt = null;
  // A broken elapsed marker would turn pauses and mode switches into NaN.
  // Fall back to the deadline or frozen time just as older timers do.
  if (!nonnegative(fields.itemElapsedMs) || (fields.deadline != null && !validMs(fields.itemRunStartedAt))) {
    delete fields.itemElapsedMs;
    delete fields.itemRunStartedAt;
  }
  if (!fields.times.some(time => time.id === fields.planTimeId)) delete fields.planTimeId;
  if (fields.timingMode === 'schedule') {
    const clock = planClock(fields, fields.planTimeId);
    // Keep a manual countdown, but never silently anchor it to another service.
    if (!clock) fields.timingMode = 'duration';
    fields.starts = clock?.starts ?? null;
  }
  return fields.deadline == null ? validMs(fields.remaining) : validMs(fields.deadline);
}

// The native adapters only allow the committed file and its temporary
// replacement. A leftover temporary write was never acknowledged. Do not
// promote it or write anything back just because the kiosk was restarted.
module.exports = function restoreTimer(text, planClock) {
  let state;
  try { state = JSON.parse(text); }
  catch { return {}; }
  if (!isRecord(state)) return {};

  const events = Array.isArray(state.events) ? state.events.filter(event => typeof event?.action === 'string') : [];
  const history = Array.isArray(state.history) ? state.history.filter(hasTotals) : [];
  if (typeof state.revision !== 'string' || !state.revision) delete state.revision;
  if (state.items == null && !state.order && !state.schedule && !state.hold) {
    preferences(state);
    const idle = { events, history };
    for (const key of ['revision', 'preferredTimingMode', 'warning', 'showNext']) {
      if (state[key] != null) idle[key] = state[key];
    }
    return idle;
  }
  // Discard the old revision along with an unusable selection. A delayed
  // command for that selection must not apply to the recovered idle kiosk.
  if (!playback(state, planClock)) return { events, history };
  if (state.undo && (state.hold || !playback(state.undo.fields, planClock))) delete state.undo;
  const { run } = state;
  if (run && (!validMs(run.checkpointAt) || !Array.isArray(run.items) ||
      run.items.length !== (state.order || state.items).length || !run.items.every(hasTotals))) {
    // Use the existing partial-run path without sacrificing playback.
    state.run = null; // A damaged checkpoint is not a pre-history timer.
  }
  return { ...state, events, history };
};
