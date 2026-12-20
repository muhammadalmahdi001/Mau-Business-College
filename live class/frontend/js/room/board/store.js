// The board's data layer in the browser. Changes show on screen at once (optimistic), are sent to the server in small batches with a
// batch id so a retry never doubles them, and what other people do arrives from the live stream. Undo and redo are per person.
import { newScene, applyOp, cloneScene, objectsOf, newId, sceneFromOps } from './lib/scene.js';

export function createStore({ api, sid, me, isStaff, onToast = () => {} }) {
  const S = `/api/v1/sessions/${sid}/l4`;
  const cid = newId('c');
  const st = {
    scene: newScene(),
    page: 'p1',
    current: 'p1',
    pages: [],
    meta: { bg: 'plain', scale: { ppu: 37.8, unit: 'cm' }, snap: 0, dark: false, name: '' },
    version: 0,
    canDraw: false,
    open: false,
    allow: [],
    online: true,
    pending: 0,
    loaded: false,
  };
  const listeners = new Set();
  const notify = (what = 'scene') => listeners.forEach(f => f(what));
  const undo = [],
    redo = [];
  let outbox = [],
    sending = false,
    timer = null,
    retry = 0,
    loadToken = 0;

  async function load(pageId) {
    const token = ++loadToken;
    try {
      const r = pageId
        ? await api.get(`${S}/board?page=${encodeURIComponent(pageId)}`)
        : await api.get(`${S}/board`);
      if (token !== loadToken) return;
      const sc = newScene();
      for (const o of r.objects) {
        sc.order.push(o.id);
        sc.map[o.id] = o;
      }
      Object.assign(st, {
        scene: sc,
        page: r.page,
        current: r.current,
        pages: r.pages,
        meta: r.meta,
        version: r.version,
        canDraw: r.canDraw,
        open: r.open,
        allow: r.allow,
        loaded: true,
        online: true,
      });
      undo.length = 0;
      redo.length = 0;
      outbox = outbox.filter(b => b.page === r.page);
      notify('load');
    } catch (e) {
      st.online = false;
      notify('status');
      throw e;
    }
  }
  // The one way the user's own changes enter: show, remember for undo, queue for sending.
  function commit(ops, { record = true, label = '' } = {}) {
    if (!ops.length) return [];
    // a learner's sticky note is held for the trainer's approval; show it as waiting straight away
    const stamped = ops.map(o =>
      o.t === 'add' && o.o
        ? { ...o, o: { ...o.o, by: me.id, ...(!isStaff && o.o.k === 'sticky' ? { state: 'pending' } : {}) } }
        : o,
    );
    const inv = [];
    for (const op of stamped) {
      try {
        const i = applyOp(st.scene, op, { trusted: true });
        inv.unshift(...i);
      } catch {
        /* skip */
      }
    }
    if (record) {
      undo.push({ inv, fwd: stamped, label });
      if (undo.length > 200) undo.shift();
      redo.length = 0;
    }
    outbox.push(...stamped.map(o => ({ ...o, page: st.page })));
    schedule();
    notify('scene');
    return inv;
  }
  function schedule(ms = 25) {
    st.pending = outbox.length;
    if (timer || sending) return;
    timer = setTimeout(flush, ms);
  }
  async function flush() {
    timer = null;
    if (sending || !outbox.length) return;
    sending = true;
    const page = outbox[0].page;
    const take = [];
    while (outbox.length && outbox[0].page === page && take.length < 150) take.push(outbox.shift());
    const batchId = newId('b');
    try {
      await api.post(`${S}/board/ops`, { page, ops: take.map(({ page: _p, ...o }) => o), batchId, cid });
      retry = 0;
      st.online = true;
      // the server decides whether a note needs approval: take its word for how the note now stands
      if (!isStaff && take.some(o => o.t === 'add' && o.o?.k === 'sticky')) {
        sending = false;
        await load(st.page).catch(() => {});
        return;
      }
    } catch (e) {
      const status = e.status || 0;
      if (status >= 400 && status < 500 && status !== 429 && status !== 408) {
        // the server refused these changes: show the truth rather than a picture that nobody else sees
        onToast(e.plain || 'The board could not take that change.', 'error');
        outbox = [];
        sending = false;
        await load(st.page).catch(() => {});
        return;
      }
      outbox.unshift(...take);
      st.online = false;
      retry = Math.min(retry + 1, 6);
      sending = false;
      notify('status');
      timer = setTimeout(flush, 600 * 2 ** retry);
      return;
    }
    sending = false;
    st.pending = outbox.length;
    notify('status');
    if (outbox.length) timer = setTimeout(flush, 5);
  }
  // Tolerant undo: skip steps whose object is gone (someone else deleted it).
  const stillValid = op => {
    if (op.t === 'upd') return !!st.scene.map[op.id];
    if (op.t === 'rep') return !!st.scene.map[op.o.id];
    if (op.t === 'add') return !st.scene.map[op.o.id];
    return true;
  };
  function step(from, to) {
    const e = from.pop();
    if (!e) return false;
    const ops = e.inv.filter(stillValid);
    const redoInv = [];
    for (const op of ops) {
      try {
        redoInv.unshift(...applyOp(st.scene, op, { trusted: true }));
      } catch {
        /* skip */
      }
    }
    to.push({ inv: redoInv, fwd: ops, label: e.label });
    outbox.push(...ops.map(o => ({ ...o, page: st.page })));
    schedule();
    notify('scene');
    return true;
  }
  const doUndo = () => step(undo, redo);
  const doRedo = () => step(redo, undo);

  // Live changes from other people (and other devices of mine).
  function onRemoteOp(d) {
    if (d.page !== st.page) return;
    if (d.cid && d.cid === cid) {
      st.version = Math.max(st.version, d.v || 0);
      return;
    }
    const op = d.op;
    try {
      if (op.t === 'add' && st.scene.map[op.o.id])
        applyOp(st.scene, { t: 'rep', o: op.o }, { trusted: true });
      else applyOp(st.scene, op, { trusted: true });
    } catch {
      return load(st.page).catch(() => {});
    }
    // a change by someone else to an object I am undoing makes that undo step meaningless: drop it quietly
    st.version = Math.max(st.version, d.v || 0);
    notify('remote');
  }
  async function resync() {
    try {
      const r = await api.get(`${S}/board/since?page=${encodeURIComponent(st.page)}&v=${st.version}`);
      if (r.reload) return load(st.page);
      for (const op of r.ops) {
        try {
          if (op.t === 'add' && st.scene.map[op.o.id])
            applyOp(st.scene, { t: 'rep', o: op.o }, { trusted: true });
          else applyOp(st.scene, op, { trusted: true });
        } catch {
          return load(st.page);
        }
      }
      st.version = r.version;
      notify('remote');
    } catch {
      /* still offline: the next reconnect tries again */
    }
  }
  const api2 = {
    st,
    cid,
    load,
    commit,
    undo: doUndo,
    redo: doRedo,
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    onRemoteOp,
    resync,
    subscribe: f => (listeners.add(f), () => listeners.delete(f)),
    notify,
    objects: () => objectsOf(st.scene),
    get: id => st.scene.map[id],
    mine: o => o.by === me.id,
    may: o => !!o && (isStaff || (o.by === me.id && !o.lock)),
    flushNow: flush,
    snapshotScene: () => cloneScene(st.scene),
    replaceFromOps: ops => {
      st.scene = sceneFromOps(ops);
      notify('load');
    },
  };
  return api2;
}
