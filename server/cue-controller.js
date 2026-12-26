'use strict';

const { randomUUID } = require('node:crypto');
const { due, nextCue } = require('./cues');
const presenter = require('./propresenter');

// One controller per kiosk. The run's ledger lives in the same atomic file as
// playback, outside undo. Only the settings and definitions live in config.
function mountCues(api, { config, save, cueHttp, read, persist, scheduled }) {
  const service = () => config().services.find(item => item.id === read().id);
  const cues = () => service()?.cues || [];
  const items = () => (read().order || read().items || []).filter(item => item.id);
  const revision = () => (read().run?.id || '-') + ':' + (config().cuesRevision || '-');
  const enabled = () => !!config().proPresenter && read().automation?.armed === revision();
  const position = (state, now) => ({ ...scheduled(state, now), now });
  const pending = () => {
    const used = new Set(read().automation?.used);
    return cues().filter(cue => !used.has(cue.id));
  };
  const sending = new Set();
  function status(view) {
    const ids = new Set(items().map(item => item.id));
    const configured = !!config().proPresenter && cues().some(cue => ids.has(cue.itemId));
    return { revision: revision(), configured, enabled: enabled(),
      next: enabled() ? nextCue(view, pending()) : null, recent: (read().automation?.recent || []).filter(record => !sending.has(record)) };
  }
  function respond(req, res) {
    res.json({ ...status(position(read(), Date.now())), serviceId: service()?.id || null,
      cues: cues(), items: items().map(({ id, title }) => ({ id, title })),
      ...(req.actor.role === 'admin' && { connection: config().proPresenter || null }) });
  }

  // Reserve before dispatch, including missed cues. Never retry an ambiguous
  // send after a crash. Persisting a result must not roll back later commands.
  let checkedAt = read().automation?.at;
  function reserve(next, action, now) {
    const state = read();
    if (!state.run || next.run?.id !== state.run.id || !state.automation) return [];
    const ledger = state.automation;
    next.automation = ledger;
    if (!enabled()) return [];
    const available = pending();
    const current = position(state, now);
    const elapsed = action === 'hold' ? [] :
      due(position(state, checkedAt ?? ledger.at), current, available);
    const changed = action === 'tick' ? [] : due(current, position(next, now), available, action);
    const used = new Set(ledger.used);
    const batch = [];
    let recent = ledger.recent;
    for (const { cue, at, missed } of [...elapsed, ...changed]) {
      if (used.has(cue.id)) continue;
      used.add(cue.id);
      // An interrupted send stays failed until its success is confirmed.
      const record = { cue, at, status: missed ? 'missed' : 'failed' };
      recent = [record, ...recent].slice(0, 10);
      if (!missed) batch.push(record);
    }
    if (action !== 'tick' || recent !== ledger.recent) {
      next.automation = { ...ledger, at: now, used: [...used], recent };
    }
    return batch;
  }

  let inFlight = 0;
  async function deliver(cue) {
    if (inFlight >= 8) return false;
    inFlight++;
    try {
      await presenter.send(cueHttp, config().proPresenter, cue);
      return true;
    } catch { return false; }
    finally { inFlight--; }
  }
  function committed(batch, now) {
    checkedAt = now;
    for (const record of batch) {
      if (Date.now() - record.at > 2000) { record.status = 'missed'; continue; }
      sending.add(record);
      void deliver(record.cue).then(sent => {
        sending.delete(record);
        const ledger = read().automation;
        if (!sent || !ledger?.recent.includes(record)) return;
        const recent = ledger.recent.map(item => item === record ? { ...record, status: 'sent' } : item);
        try { persist({ ...read(), automation: { ...ledger, recent } }); }
        catch { /* Reservation already saved. Never send twice. */ }
      });
    }
  }
  function tick() {
    if (!enabled()) return;
    const now = Date.now();
    const next = { ...read() };
    const batch = reserve(next, 'tick', now);
    if (next.automation !== read().automation) {
      try { persist(next); }
      catch { return; } // Do not send without durable deduplication.
    }
    committed(batch, now);
  }

  const stale = res => res.status(409).json({ error: 'Cues or service changed. Refresh and try again.' });
  api.get('/api/cues', respond);
  api.post('/api/cues/connections', (req, res) => {
    const body = req.body || {};
    if (body.revision !== revision()) return stale(res);
    const target = presenter.connection(body.connection);
    if (!target && body.connection !== null) return res.status(400).json({ error: 'Enter a private IPv4 address and port 1–65535.' });
    save({ proPresenter: target, cuesRevision: randomUUID() });
    respond(req, res);
  });
  api.post('/api/cues', (req, res) => {
    const body = req.body || {};
    const active = service();
    if (!active || body.serviceId !== active.id || body.revision !== revision()) return stale(res);
    const ids = new Set(items().map(item => item.id));
    const previous = new Map(cues().map(cue => [cue.id, cue]));
    const list = body.cues;
    if (!Array.isArray(list) || list.length > 50 || list.some(cue => !cue ||
        (cue.id != null && !previous.has(cue.id)) ||
        (!ids.has(cue.itemId) && previous.get(cue.id)?.itemId !== cue.itemId))) {
      return res.status(400).json({ error: 'Use up to 50 cues for items on this service.' });
    }
    const checked = presenter.rules(list.map(cue => ({ ...cue, id: cue.id ?? randomUUID() })));
    if (!checked) return res.status(400).json({ error: 'Check the cue timing, macro ID or stage message.' });
    save({ services: config().services.map(s => s === active ? { ...s, cues: checked } : s), cuesRevision: randomUUID() });
    respond(req, res);
  });
  api.post('/api/cues/enabled', (req, res) => {
    const body = req.body || {};
    if (typeof body.enabled !== 'boolean') return res.status(400).json({ error: 'Choose on or off.' });
    if (body.enabled && body.revision !== revision()) return stale(res);
    const now = Date.now();
    if (body.enabled && !status(position(read(), now)).configured) {
      return res.status(409).json({ error: 'Save a connection and a matching cue first.' });
    }
    if (body.enabled !== enabled()) {
      const ledger = read().automation || { used: [], recent: [] };
      persist({ ...read(), automation: { ...ledger, armed: body.enabled ? revision() : null, at: now } });
      checkedAt = now;
    }
    respond(req, res);
  });
  api.post('/api/cues/test', async (req, res) => {
    const body = req.body || {};
    if (!service() || body.serviceId !== service().id || body.revision !== revision()) return stale(res);
    const cue = cues().find(c => c.id === body.id);
    if (!cue || !config().proPresenter) return res.status(400).json({ error: 'Save the connection and cue first.' });
    if (read().hold) return res.status(409).json({ error: 'Release emergency hold first.' });
    if (!await deliver(cue)) return res.status(502).json({ error: 'Could not send the cue to ProPresenter.' });
    respond(req, res);
  });
  return { reserve, committed, tick, status };
}

module.exports = { mountCues };
