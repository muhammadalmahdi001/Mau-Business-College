// B12-017 (LC-381): key rotation that actually rotates. Builds on the key custody register (B9-121). Per key: the ledger signing key and the session token secret are rotated by this service (the token secret live, with a grace period so nobody is signed out); the invite and share-link secrets are rotated and take effect at the next restart; the backup and portal integration keys are manual and get a tracked checklist. Rotating needs a reason and a second administrator’s approval; every step is in the ledger and updates the register’s “last rotated” date. A daily check alerts when a key is overdue.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act } from '../../../lib/b12.js';
import { keysFor, seal, readMaybeEncrypted } from '../../../core/atrest.js';
const EXEC = {
  ledgerKey: 'automatic',
  tokenSecret: 'automatic_with_grace',
  inviteSecret: 'on_restart',
  linkSecret: 'on_restart',
  backupKey: 'manual',
  integrationKey: 'manual',
};
const CHECK = {
  backupKey: [
    'Take a fresh backup with the new key',
    'Restore it into a scratch folder and confirm it opens (run the restore rehearsal drill)',
    'Retire the old key only after that',
  ],
  integrationKey: [
    'Issue the new key in the college portal',
    'Switch the portal integration setting to the new key',
    'Revoke the old key in the portal',
  ],
};
export default multi({
  id: 'key-rotation',
  code: 'B12-017',
  group: 'gov12',
  order: 6017,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-381': [
      'B',
      'Keys are rotated through one controlled flow: dual approval, automatic rotation of the ledger key and the token secret (live, with a grace period), restart-time rotation of invite and link secrets, tracked checklists for backup and portal keys, ledger entries, register dates updated, overdue alerts',
    ],
  },
  name: 'Key rotation with dual approval',
  summary:
    'Choose a key, say why, and a different administrator approves. The ledger signing key is replaced at once (old checkpoints still verify). The session token secret is replaced live and old sessions keep working for an hour, so nobody is signed out. Invite and share-link secrets are replaced in the secrets file and apply at the next restart. Backup and portal keys are done by hand with a checklist you tick off. Keys more than a week past their due date raise an alert.',
  actions: [
    sget(
      'Rotation plan',
      '/api/v1/b12/keys/plan',
      { type: 'table', path: 'plan', columns: ['key', 'label', 'method', 'status', 'dueInDays', 'pending'] },
      { who: ['admin'], auto: true },
    ),
    act(
      'request',
      'Request rotation',
      'POST',
      '/api/v1/b12/keys/:key/request',
      { type: 'kv' },
      { who: ['admin'], fields: [{ name: 'reason', type: 'text', label: 'Reason' }] },
    ),
    act(
      'approve',
      'Approve (second administrator)',
      'POST',
      '/api/v1/b12/keys/requests/:id/approve',
      { type: 'kv' },
      { who: ['admin'], confirm: 'Rotate this key now?' },
    ),
    act(
      'reject',
      'Reject',
      'POST',
      '/api/v1/b12/keys/requests/:id/reject',
      { type: 'kv' },
      { who: ['admin'] },
    ),
    act(
      'step',
      'Tick a checklist step',
      'POST',
      '/api/v1/b12/keys/requests/:id/step',
      { type: 'kv' },
      { who: ['admin'], fields: [{ name: 'index', type: 'number', label: 'Step number' }] },
    ),
  ],
  routes(ctx) {
    const Q = () => ctx.db.t('b12_key_requests');
    const K = () => ctx.db.t('b9_keys');
    const GRACE = 3600000;
    const label = {
      tokenSecret: 'Session token signing key',
      inviteSecret: 'Invite link signing key',
      linkSecret: 'Share-link signing key',
      ledgerKey: 'Audit ledger signing key',
      backupKey: 'Backup encryption key',
      integrationKey: 'Portal integration key',
    };
    const sf = path.join(ctx.cfg.dataDir, 'secrets.json');
    const rewriteSecrets = fn => {
      const dir = ctx.cfg.dataDir;
      const keys = ctx.db.keys || keysFor(dir);
      const raw = fs.readFileSync(sf);
      const o = JSON.parse(readMaybeEncrypted(sf, dir).text);
      fn(o);
      const text = JSON.stringify(o);
      fs.writeFileSync(sf + '.tmp', keys.on ? seal(text, keys.current, 'secrets.json') : text, {
        mode: 0o600,
      });
      fs.renameSync(sf + '.tmp', sf);
      void raw;
    };
    const stamp = (key, by) => {
      const row = K().find(x => x.key === key);
      const patch = { lastRotatedAt: Date.now(), revokedAt: null };
      row
        ? K().update(row.id, patch)
        : K().insert({ key, registeredAt: Date.now(), owner: 'recorded by rotation (' + by + ')', ...patch });
    };
    const envManaged = key => key === 'tokenSecret' && !!process.env.LC_TOKEN_SECRET;
    const execute = (key, by) => {
      switch (key) {
        case 'ledgerKey': {
          const id = ctx.checkpoints.rotate();
          ctx.checkpoints.checkpoint('rotation');
          return { done: true, detail: 'new ledger key ' + id };
        }
        case 'tokenSecret': {
          if (envManaged(key))
            throw new ctx.HttpError(409, 'managed_by_environment', {
              hint: 'LC_TOKEN_SECRET is set in the environment; change it there and restart',
            });
          const next = crypto.randomBytes(32).toString('hex');
          const prev = ctx.auth.setSecret(next, GRACE);
          rewriteSecrets(o => {
            o.tokenSecret = next;
            o.previous = prev;
          });
          return { done: true, detail: `live; old sessions stay valid for ${GRACE / 60000} minutes` };
        }
        case 'inviteSecret':
        case 'linkSecret': {
          rewriteSecrets(o => {
            o[key] = crypto.randomBytes(32).toString('hex');
          });
          return {
            done: true,
            detail:
              'written to the secrets file; applies at the next restart; open invites and share links must be reissued',
            restartNeeded: true,
          };
        }
        default:
          return { done: false, checklist: CHECK[key].map(s => ({ step: s, doneAt: null })) };
      }
    };
    const view = q => ({
      id: q.id,
      key: q.key,
      status: q.status,
      requestedBy: q.requestedBy,
      reason: q.reason,
      approvedBy: q.approvedBy || null,
      result: q.result || null,
      checklist: q.checklist || null,
      createdAt: q.createdAt,
    });
    const plan = () =>
      Object.keys(EXEC).map(key => {
        const row = K().find(x => x.key === key);
        const due = row
          ? (row.lastRotatedAt || row.registeredAt) + (row.rotateEveryDays || 180) * 86400000
          : null;
        const open = Q().find(q => q.key === key && ['requested', 'in_progress'].includes(q.status));
        return {
          key,
          label: label[key],
          method: EXEC[key],
          status: !row ? 'no owner recorded' : due < Date.now() ? 'overdue' : 'in date',
          dueInDays: due ? Math.round((due - Date.now()) / 86400000) : null,
          pending: open ? open.status + ' (' + open.id + ')' : null,
        };
      });
    ctx.route('GET', '/api/v1/b12/keys/plan', { need: 'admin' }, () => ({
      plan: plan(),
      requests: Q()
        .all()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 30)
        .map(view),
    }));
    ctx.route('POST', '/api/v1/b12/keys/:key/request', { need: 'admin', status: 201 }, r => {
      const key = r.params.key;
      if (!EXEC[key]) throw new ctx.HttpError(404, 'unknown_key');
      const b = ctx.validate(r.body, { reason: 'str:10..300' });
      if (Q().find(q => q.key === key && ['requested', 'in_progress'].includes(q.status)))
        throw new ctx.HttpError(409, 'rotation_already_open');
      const q = Q().insert({ key, status: 'requested', requestedBy: r.user.id, reason: b.reason });
      ctx.log.audit(r, 'key.rotation_requested', { key, reason: b.reason }, q.id);
      return { request: view(q) };
    });
    ctx.route('POST', '/api/v1/b12/keys/requests/:id/reject', { need: 'admin' }, r => {
      const q = Q().get(r.params.id);
      if (!q || q.status !== 'requested') throw new ctx.HttpError(404, 'no_open_request');
      Q().update(q.id, { status: 'rejected', approvedBy: r.user.id });
      ctx.log.audit(r, 'key.rotation_rejected', { key: q.key }, q.id);
      return { request: view(Q().get(q.id)) };
    });
    ctx.route('POST', '/api/v1/b12/keys/requests/:id/approve', { need: 'admin' }, r => {
      const q = Q().get(r.params.id);
      if (!q || q.status !== 'requested') throw new ctx.HttpError(404, 'no_open_request');
      if (q.requestedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      const out = execute(q.key, r.user.name || r.user.id);
      const patch = { approvedBy: r.user.id, approvedAt: Date.now() };
      if (out.done) {
        stamp(q.key, r.user.externalId || r.user.id);
        Q().update(q.id, {
          ...patch,
          status: 'done',
          result: out.detail,
          restartNeeded: !!out.restartNeeded,
        });
        ctx.log.audit(r, 'key.rotated', { key: q.key, method: EXEC[q.key], detail: out.detail }, q.id);
      } else {
        Q().update(q.id, { ...patch, status: 'in_progress', checklist: out.checklist });
        ctx.log.audit(r, 'key.rotation_started_manual', { key: q.key }, q.id);
      }
      return { request: view(Q().get(q.id)) };
    });
    ctx.route('POST', '/api/v1/b12/keys/requests/:id/step', { need: 'admin' }, r => {
      const q = Q().get(r.params.id);
      if (!q || q.status !== 'in_progress') throw new ctx.HttpError(404, 'no_manual_rotation_in_progress');
      const b = ctx.validate(r.body, { index: 'int:1..10' });
      const cl = q.checklist.map(x => ({ ...x }));
      const i = b.index - 1;
      if (!cl[i]) throw new ctx.HttpError(400, 'no_such_step');
      if (cl.slice(0, i).some(x => !x.doneAt)) throw new ctx.HttpError(409, 'earlier_steps_first');
      cl[i].doneAt = Date.now();
      cl[i].by = r.user.id;
      const finished = cl.every(x => x.doneAt);
      Q().update(q.id, {
        checklist: cl,
        ...(finished ? { status: 'done', result: 'checklist complete' } : {}),
      });
      if (finished) {
        stamp(q.key, r.user.externalId || r.user.id);
        ctx.log.audit(r, 'key.rotated', { key: q.key, method: 'manual' }, q.id);
      }
      return { request: view(Q().get(q.id)) };
    });
    ctx.b12 = Object.assign(ctx.b12 || {}, {
      keyRotation: {
        plan,
        overdueScan: () => {
          let n = 0;
          for (const p of plan()) {
            const row = K().find(x => x.key === p.key);
            const days = row
              ? (Date.now() -
                  ((row.lastRotatedAt || row.registeredAt) + (row.rotateEveryDays || 180) * 86400000)) /
                86400000
              : 0;
            if (days > 7) {
              ctx.kit.alert({
                kind: 'key.rotation.overdue',
                severity: 'warning',
                audience: 'admins',
                key: 'b12-keyoverdue:' + p.key,
                ttlMs: 7 * 86400000,
                text: `${p.label} is ${Math.round(days)} days past its rotation date.`,
              });
              n++;
            }
          }
          return n;
        },
      },
    });
    ctx.kit.every('b12-key-overdue-check', 24 * 3600000, () => ctx.b12.keyRotation.overdueScan(), {
      name: 'Key rotation overdue check',
    });
  },
});
