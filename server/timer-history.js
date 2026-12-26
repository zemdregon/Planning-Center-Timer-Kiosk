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

function makeRun(state, now, partial = false) {
  return {
    id: crypto.randomUUID(), serviceId: state.id, name: state.name,
    openedAt: now, startedAt: null, checkpointAt: now, partial,
    items: (state.order || state.items || []).map(item => ({ title: item.title, plannedSeconds: item.seconds || 0, actualMs: 0 })),
  };
}

function accrue(run, state, now, scheduled) {
  if (!run) return null;
  const from = Math.min(now, run.checkpointAt);
  const next = { ...run, checkpointAt: now };
  if (now === from || state.hold || !state.items) return next;
  const add = (index, start, end) => {
    if (index < 0 || !next.items[index] || end <= start) return;
    if (next.items === run.items) next.items = run.items.slice();
    const item = next.items[index];
    next.items[index] = { ...item, actualMs: item.actualMs + (end - start) };
    if (next.startedAt == null || start < next.startedAt) next.startedAt = start;
  };
  if (state.schedule) {
    const view = scheduled(state, now);
    // Walk back only as far as the previous checkpoint. The current item
    // includes any overtime, and notes consume no time.
    let end = now;
    for (let i = view.index; i >= 0 && end > from; i--) {
      const start = view.starts?.[i];
      if (!Number.isFinite(start) || !view.items[i].seconds) continue;
      add(view.itemSlots?.[i] ?? i, Math.max(from, start), end);
      end = start;
    }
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
    actor: { username: actor?.username || 'Local kiosk', role: actor?.role || 'admin' },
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

module.exports = { fingerprint, planSlots, makeRun, accrue, report, appendEvent, summarize, MAX_RUNS };
