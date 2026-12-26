'use strict';

const crypto = require('node:crypto');
const MAX_EVENTS = 250;
const MAX_RUNS = 100;

function fingerprint(items, times) {
  return crypto.createHash('sha256').update(JSON.stringify({ items, times })).digest('hex');
}

function planSlots(state, scheduleId) {
  const order = state.order || state.items || [];
  return order.map((item, index) => ({ item, index }))
    .filter(({ item }) => !scheduleId || !item.excluded?.includes(scheduleId));
}

// Early timers kept the filtered items after manual takeover, but did not
// store their positions. Match the whole saved list, including exclusions:
// two service times can have different readings with the same title.
function legacySelection(state) {
  if (state.schedule || state.itemSlots || !state.order || state.items.length >= state.order.length) return null;
  const saved = JSON.stringify(state.items);
  const times = new Set([state.planTimeId, ...(state.times || []).map(time => time.id)]);
  for (const planTimeId of times) {
    const slots = planSlots(state, planTimeId);
    if (slots.length === state.items.length && JSON.stringify(slots.map(({ item }) => item)) === saved) {
      return { planTimeId, itemSlots: slots.map(({ index }) => index) };
    }
  }
  return null;
}

function makeRun(state, now, partial = false) {
  return {
    id: crypto.randomUUID(), serviceId: state.id, name: state.name,
    openedAt: now, startedAt: null, checkpointAt: now, partial,
    items: (state.order || state.items || []).map(item => ({ title: item.title, plannedSeconds: item.seconds || 0, actualMs: 0 })),
  };
}

function accrue(run, state, now, scheduled) {
  if (!run) return null;
  // Automatic playback follows absolute slots. Avoid counting those twice
  // during a clock correction. Manual playback can resume from any time.
  const from = run.checkpointAt;
  if (state.schedule && now < from) return run;
  const next = { ...run, checkpointAt: now, items: run.items.map(item => ({ ...item })) };
  if (now <= from || state.hold || !state.items) return next;
  const add = (index, start, end) => {
    if (index < 0 || !next.items[index] || end <= start) return;
    next.items[index].actualMs += end - start;
    if (next.startedAt == null || start < next.startedAt) next.startedAt = start;
  };
  if (state.schedule) {
    const view = scheduled(state, now);
    const slots = planSlots(state, state.schedule);
    const timed = slots.map(({ item, index }, slot) => ({ item, index, start: view.starts?.[slot] }))
      .filter(entry => entry.item.seconds > 0 && Number.isFinite(entry.start));
    timed.forEach((entry, i) => add(entry.index, Math.max(from, entry.start),
      Math.min(now, timed[i + 1]?.start ?? now)));
  } else if (state.deadline != null) {
    const index = state.itemSlots?.[state.index] ?? state.index;
    add(index, from, now);
  }
  return next;
}

function report(run, state, now, reason = null) {
  if (!run) return null;
  // A newly loaded manual order includes every row. Its suggested time is
  // only a reference until the operator chooses a filtered order. Automatic
  // playback, on the other hand, derives its rows from the selected time.
  const slots = !state.schedule && state.itemSlots ? new Set(state.itemSlots) : null;
  const time = state.schedule || state.planTimeId;
  const items = run.items.map((item, index) => {
    const excluded = slots ? !slots.has(index) : time && state.order?.[index]?.excluded?.includes(time);
    return { ...item, plannedSeconds: excluded ? 0 : item.plannedSeconds };
  });
  const actualMs = items.reduce((sum, item) => sum + item.actualMs, 0);
  const plannedSeconds = items.reduce((sum, item) => sum + item.plannedSeconds, 0);
  return { id: run.id, serviceId: run.serviceId, name: run.name,
    openedAt: run.openedAt, startedAt: run.startedAt, endedAt: reason ? now : null,
    updatedAt: now, reason, partial: !!run.partial, planTimeId: state.planTimeId || null,
    plannedSeconds, actualMs, varianceMs: actualMs - plannedSeconds * 1000, items };
}

function appendEvent(events, action, actor, now, state, detail = {}) {
  const event = { id: crypto.randomUUID(), action, at: now,
    actor: { username: actor?.username || 'Local kiosk', role: actor?.role || 'admin', ...(actor?.local === true && { local: true }) },
    runId: state.run?.id || null, serviceId: state.id || null, itemIndex: state.index ?? null, ...detail };
  return [...(events || []), event].slice(-MAX_EVENTS);
}

function summarize(history) {
  const total = history.reduce((result, run) => ({
    count: result.count + 1,
    plannedSeconds: result.plannedSeconds + run.plannedSeconds,
    actualMs: result.actualMs + run.actualMs,
  }), { count: 0, plannedSeconds: 0, actualMs: 0 });
  return { ...total, varianceMs: total.actualMs - total.plannedSeconds * 1000 };
}

module.exports = { fingerprint, planSlots, legacySelection, makeRun, accrue, report, appendEvent, summarize, MAX_RUNS };
