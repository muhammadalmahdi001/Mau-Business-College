// B7-002: a heartbeat file records whether the last run stopped cleanly; after an unclean stop the tail of the audit ledger is re-verified and administrators are told.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv, b7t } from '../../../lib/b7.js';
import { canonical, sha256 } from '../../../core/util.js';
export const verifyTail = (events, n = 200) => {
  const tail = events.slice(-n);
  let bad = null;
  for (let i = 0; i < tail.length; i++) {
    const { hash, ...rest } = tail[i];
    if (sha256(canonical(rest)) !== hash) {
      bad = { seq: tail[i].seq, why: 'hash_mismatch' };
      break;
    }
    if (i > 0 && tail[i].prevHash !== tail[i - 1].hash) {
      bad = { seq: tail[i].seq, why: 'chain_break' };
      break;
    }
  }
  return { checked: tail.length, ok: !bad, bad };
};
export default svc({
  id: 'unclean-shutdown-detector',
  code: 'B7-002',
  group: 'ops7',
  order: 801,
  who: ['admin'],
  name: 'Unclean-shutdown detector: crash or power loss recognised at next start, ledger tail re-verified',
  summary:
    'The server rewrites a small state file every 5 seconds and marks it clean when it stops normally. If the next start finds it not marked clean, the gap is recorded, the newest 200 ledger events are re-checked (hash and chain) and one alert goes to administrators.',
  actions: [
    get(
      'Shutdown history',
      '/api/v1/b7/ops/shutdowns',
      {
        type: 'table',
        rows: 'history',
        cols: [
          { key: 'at', label: 'Detected', fmt: 'time' },
          { key: 'clean', label: 'Clean stop', fmt: 'bool' },
          { key: 'gapMs', label: 'Silent for', fmt: 'dur' },
          { key: 'tailOk', label: 'Ledger tail ok', fmt: 'bool' },
        ],
      },
      { auto: true },
    ),
  ],
  init(ctx) {
    const f = path.join(ctx.cfg.dataDir, 'run-state.json');
    let prev = null;
    try {
      prev = JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {}
    const T = b7t(ctx)('shutdowns');
    let row = null;
    if (prev) {
      row = T.insert({
        at: Date.now(),
        prevPid: prev.pid,
        prevStartedAt: prev.startedAt,
        lastBeat: prev.beat,
        clean: prev.clean === true,
        gapMs: Date.now() - prev.beat,
        tailOk: null,
        tail: null,
      });
    }
    const state = { pid: process.pid, startedAt: Date.now(), beat: Date.now(), clean: false };
    const write = () => {
      state.beat = Date.now();
      try {
        fs.writeFileSync(f + '.tmp', JSON.stringify(state));
        fs.renameSync(f + '.tmp', f);
      } catch {}
    };
    write();
    const t = setInterval(write, 5000);
    t.unref();
    ctx.timers.push(t);
    ctx.b7 = ctx.b7 || {};
    ctx.b7.shutdownCheck = () => {
      if (!row || row.clean) return null;
      const tail = verifyTail(ctx.audit.read());
      T.update(row.id, { tailOk: tail.ok, tail });
      ctx.kit.alert({
        kind: 'ops.unclean_shutdown',
        severity: tail.ok ? 'warning' : 'critical',
        key: 'unclean:' + row.id,
        text: `Previous run stopped without a clean shutdown (silent ${Math.round(row.gapMs / 1000)} s). Ledger tail ${tail.ok ? 'verified' : 'FAILED at seq ' + tail.bad?.seq}.`,
        audience: 'admins',
        ttlMs: 86400000,
      });
      return tail;
    };
    if (row && !row.clean)
      setTimeout(() => {
        try {
          ctx.b7.shutdownCheck();
        } catch {}
      }, 1500).unref();
    let stopFn;
    Object.defineProperty(ctx, 'stop', {
      configurable: true,
      get: () => stopFn,
      set: v => {
        stopFn = async () => {
          state.clean = true;
          write();
          return v();
        };
      },
    });
    ctx.route('GET', '/api/v1/b7/ops/shutdowns', { need: 'admin' }, () => ({
      pid: process.pid,
      history: T.all()
        .sort((a, b) => b.at - a.at)
        .slice(0, 50),
    }));
  },
});
