// B11-077: background jobs run on exactly one instance: a lease file (or shared path) with an owner and an expiry, renewed while the owner lives (LC-535).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget } from '../../../lib/b11.js';
export function tryAcquire(file, owner, ttlMs, now = Date.now()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let cur = null;
  try {
    cur = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  if (cur && cur.owner !== owner && cur.until > now)
    return { held: false, owner: cur.owner, until: cur.until };
  const next = { owner, until: now + ttlMs, term: (cur?.term || 0) + (cur?.owner === owner ? 0 : 1) };
  const tmp = file + '.' + owner.slice(0, 8) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next));
  try {
    if (cur && cur.owner !== owner) {
      const again = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (again.owner !== cur.owner || again.until !== cur.until) {
        fs.unlinkSync(tmp);
        return { held: false, owner: again.owner, until: again.until };
      }
    }
    fs.renameSync(tmp, file);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return { held: false };
  }
  return { held: true, owner, until: next.until, term: next.term };
}
export default multi({
  id: 'job-lease',
  code: 'B11-077',
  group: 'storage11',
  order: 4177,
  who: ['admin'],
  st: 'B',
  limit:
    'The lease file must be on storage every instance can see (shared volume); a PostgreSQL advisory lock (B11-075) is the stronger choice across hosts.',
  closes: {
    'LC-535': [
      'P',
      'Background jobs (reminders, sweeps, checkpoints, backups) run on one lease-holding instance and are skipped on the others, with takeover after the lease expires; the web and media layers are not yet split into separate processes',
    ],
  },
  name: 'Background job lease: only one instance runs the jobs',
  summary:
    'Every instance tries to take a lease (owner and expiry) kept in a shared file. Only the holder runs the scheduled jobs; the others skip them (“not leader”). The holder renews every 10 seconds; if it dies the lease expires after 30 seconds and another instance takes over, with a rising term number so a stale holder can be recognised.',
  actions: [
    sget('Lease', '/api/v1/b11/ha/lease', { type: 'kv', path: 'result' }, { auto: true, who: ['admin'] }),
  ],
  routes(ctx) {
    const file = process.env.LC_LEASE_FILE || path.join(ctx.cfg.dataDir, 'job.lease');
    const owner = process.env.LC_INSTANCE_ID || crypto.randomBytes(6).toString('hex') + '-' + process.pid;
    const on = process.env.LC_JOB_LEASE === '1';
    const st = { held: !on, term: 0, lastOwner: null };
    const renew = () => {
      const r = tryAcquire(file, owner, 30000);
      st.held = r.held;
      st.term = r.term ?? st.term;
      st.lastOwner = r.owner ?? st.lastOwner;
      return r;
    };
    const prev = ctx.b11?.isLeader;
    ctx.b11 = ctx.b11 || {};
    ctx.b11.isLeader = () => (prev ? prev() : true) && (on ? st.held : true);
    if (on) {
      renew();
      const t = setInterval(renew, 10000);
      t.unref?.();
      ctx.timers.push(t);
      ctx.bus.on('shutdown', () => {
        try {
          if (JSON.parse(fs.readFileSync(file, 'utf8')).owner === owner) fs.unlinkSync(file);
        } catch {}
      });
    }
    ctx.b11.leaseAcquire = renew;
    ctx.route('GET', '/api/v1/b11/ha/lease', { need: 'admin' }, () => {
      let cur = null;
      try {
        cur = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {}
      return {
        result: {
          enabled: on,
          thisInstance: owner,
          holdsLease: st.held,
          term: st.term,
          lease: cur ? { owner: cur.owner, expiresInMs: cur.until - Date.now(), term: cur.term } : null,
        },
      };
    });
  },
});
