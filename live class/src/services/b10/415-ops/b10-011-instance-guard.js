// B10-011: refuses to let a second server process run on the same data directory. The data store is single-writer: two processes would silently overwrite each other (LC-005, LC-087).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget } from '../../../lib/b10.js';
const HELD = new Set();
process.on('exit', () => {
  for (const f of HELD) f();
});
const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
export const acquire = (file, pid = process.pid, now = Date.now()) => {
  const dir = fs.realpathSync(path.dirname(file));
  const mine = { pid, bootId: crypto.randomBytes(6).toString('hex'), startedAt: now, dir };
  for (let i = 0; i < 3; i++) {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, JSON.stringify(mine));
      fs.closeSync(fd);
      return { ok: true, lock: mine };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let cur = null;
      try {
        cur = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {}
      if (cur && cur.pid !== pid && (!cur.dir || cur.dir === dir) && alive(cur.pid))
        return { ok: false, holder: cur };
      try {
        fs.unlinkSync(file);
      } catch {}
    }
  }
  return { ok: false, holder: null };
};
export const release = (file, lock) => {
  try {
    const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cur.bootId === lock.bootId) fs.unlinkSync(file);
  } catch {}
};
export default multi({
  id: 'instance-guard',
  code: 'B10-011',
  group: 'ops10',
  order: 0.2,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-005': [
      'P',
      'A second server process on the same data directory is refused at start-up, so the single-writer assumption is enforced instead of assumed; running several servers side by side needs the shared database',
    ],
    'LC-087': [
      'P',
      'Seat counts stay correct because exactly one process owns the data; multi-server deployments need the shared database',
    ],
  },
  name: 'Single-instance guard: one server process per data directory, enforced at start-up',
  summary:
    'At start-up the server creates an exclusive lock file in its data directory holding its process number. A second server started on the same directory finds a live owner and stops with a clear message instead of starting; a lock left by a crashed process (its process number no longer exists) is taken over automatically. The lock is removed on clean shutdown. The status shows who owns the directory.',
  actions: [
    sget('Owner', '/api/v1/b10/ops/instance', { type: 'kv', path: 'result' }, { auto: true, who: ['admin'] }),
  ],
  routes(ctx) {
    const file = path.join(ctx.cfg.dataDir, 'instance.lock');
    const a = acquire(file);
    if (!a.ok) {
      const e = new Error(
        `data directory ${ctx.cfg.dataDir} is already in use by process ${a.holder?.pid ?? 'unknown'} (started ${a.holder ? new Date(a.holder.startedAt).toISOString() : '?'}). Stop it first or use another LC_DATA_DIR.`,
      );
      e.code = 'LC_INSTANCE_LOCKED';
      throw e;
    }
    const lock = a.lock;
    const stop = () => release(file, lock);
    HELD.add(stop);
    ctx.b10 = Object.assign(ctx.b10 || {}, {
      instanceLock: lock,
      releaseInstanceLock: () => {
        stop();
        HELD.delete(stop);
      },
    });
    ctx.route('GET', '/api/v1/b10/ops/instance', { need: 'admin' }, () => ({
      result: {
        pid: lock.pid,
        bootId: lock.bootId,
        startedAt: new Date(lock.startedAt).toISOString(),
        lockFile: path.relative(ctx.cfg.dataDir, file),
        ownerAlive: alive(lock.pid),
      },
    }));
  },
});
