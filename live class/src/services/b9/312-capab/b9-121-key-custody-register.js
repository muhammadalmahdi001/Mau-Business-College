// B9-121: who owns each secret key, when it was last rotated, when it is due, and the written rotation and revocation procedure (LC-381).
import { multi, sget, act, b9t, round, textOut } from '../../../lib/b9.js';
const KEYS = {
  tokenSecret: [
    'Session token signing key',
    'Changing it signs everyone out at once. Restart is not needed if set through LC_TOKEN_SECRET before start.',
  ],
  inviteSecret: ['Invite link signing key', 'Old invites stop working; reissue open invites.'],
  linkSecret: ['Share-link signing key', 'Existing share links stop working; reissue them.'],
  ledgerKey: [
    'Audit ledger signing key',
    'Use the ledger key-rotation route; the old key stays on record to verify older checkpoints.',
  ],
  backupKey: [
    'Backup encryption key',
    'Take a fresh backup with the new key first, then retire the old key only after a verified restore.',
  ],
  integrationKey: [
    'Portal integration key',
    'Issue the new key in the portal, switch the setting, then revoke the old key there.',
  ],
};
const DAYS = 180;
const view = (ctx, T) => {
  const have = new Set(Object.keys(ctx.cfg.secrets || {}));
  return Object.entries(KEYS).map(([k, [label]]) => {
    const row = T.find(x => x.key === k);
    const due = row
      ? (row.lastRotatedAt || row.registeredAt) + (row.rotateEveryDays || DAYS) * 86400000
      : null;
    const st = !row
      ? 'no owner recorded'
      : row.revokedAt
        ? 'revoked'
        : due < Date.now()
          ? 'rotation overdue'
          : 'in date';
    return {
      key: k,
      label,
      present: have.has(k) || k === 'ledgerKey' || k === 'backupKey' || k === 'integrationKey' ? 'yes' : 'no',
      owner: row?.owner || '—',
      rotateEveryDays: row?.rotateEveryDays || DAYS,
      lastRotated: row?.lastRotatedAt || null,
      dueInDays: due ? round((due - Date.now()) / 86400000, 0) : null,
      status: st,
    };
  });
};
export default multi({
  id: 'key-custody-register',
  code: 'B9-121',
  group: 'cap9',
  order: 2121,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-381': [
      'P',
      'Register of key owners, rotation dates, overdue alerts and a written procedure per key; the keys themselves are rotated by their own routes or settings',
    ],
  },
  name: 'Key custody register: owner, rotation date and procedure for every secret key',
  summary:
    'Lists the six secret keys of the system with a named owner, a rotation interval (default 180 days), the last rotation, days until due, and a status: no owner recorded, in date, rotation overdue or revoked. Recording an owner or a rotation, and revoking a key, each need a reason and are written to the ledger. The procedure download tells the owner exactly how to rotate or revoke each key and what breaks when they do. The register never stores key values.',
  actions: [
    sget(
      'Register',
      '/api/v1/b9/cap/keys',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'label', label: 'Key' },
          { key: 'owner', label: 'Owner' },
          { key: 'lastRotated', label: 'Last rotated', fmt: 'time' },
          { key: 'dueInDays', label: 'Due in (days)' },
          { key: 'status', label: 'Status' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'record',
      'Record owner or rotation',
      'POST',
      '/api/v1/b9/cap/keys',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'key', label: 'Key name', type: 'text' },
          { name: 'owner', label: 'Owner (name and role)', type: 'text' },
          { name: 'rotated', label: 'Rotated just now? (yes/no)', type: 'text', optional: true },
          {
            name: 'rotateEveryDays',
            label: 'Rotate every (days)',
            type: 'number',
            default: 180,
            optional: true,
          },
          { name: 'reason', label: 'Reason', type: 'text' },
        ],
      },
    ),
    act(
      'revoke',
      'Revoke a key',
      'POST',
      '/api/v1/b9/cap/keys/revoke',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        confirm: 'Mark this key revoked? The key itself must be changed where it is stored.',
        fields: [
          { name: 'key', label: 'Key name', type: 'text' },
          { name: 'reason', label: 'Reason', type: 'text' },
        ],
      },
    ),
    sget(
      'Procedure document',
      '/api/v1/b9/cap/keys/procedure',
      { type: 'download', file: 'key-procedures.txt' },
      { who: ['admin', 'auditor'] },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('keys');
    const R = { need: 'any', roles: ['admin', 'auditor'] };
    ctx.route('GET', '/api/v1/b9/cap/keys', R, () => {
      const rows = view(ctx, T());
      return {
        rows,
        summary: `${rows.filter(x => x.status === 'rotation overdue').length} overdue, ${rows.filter(x => x.status === 'no owner recorded').length} without an owner, of ${rows.length}.`,
      };
    });
    ctx.route('POST', '/api/v1/b9/cap/keys', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        key: 'str:3..40',
        owner: 'str:3..120',
        rotated: 'str:0..5?',
        rotateEveryDays: 'int:7..1095?',
        reason: 'str:5..300',
      });
      if (!KEYS[b.key]) throw new ctx.HttpError(400, 'unknown_key_name');
      const row = T().find(x => x.key === b.key);
      const rot = /^y/i.test(b.rotated || '');
      const patch = {
        owner: b.owner,
        rotateEveryDays: b.rotateEveryDays || row?.rotateEveryDays || DAYS,
        ...(rot ? { lastRotatedAt: Date.now(), revokedAt: null } : {}),
      };
      const out = row
        ? T().update(row.id, patch)
        : T().insert({ key: b.key, registeredAt: Date.now(), ...patch });
      ctx.log.audit(
        r,
        rot ? 'b9.key_rotated' : 'b9.key_owner_recorded',
        { key: b.key, owner: b.owner, reason: b.reason },
        out.id,
      );
      return { result: { key: b.key, owner: out.owner, rotated: rot } };
    });
    ctx.route('POST', '/api/v1/b9/cap/keys/revoke', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { key: 'str:3..40', reason: 'str:5..300' });
      if (!KEYS[b.key]) throw new ctx.HttpError(400, 'unknown_key_name');
      const row = T().find(x => x.key === b.key);
      const out = row
        ? T().update(row.id, { revokedAt: Date.now() })
        : T().insert({ key: b.key, registeredAt: Date.now(), owner: 'unassigned', revokedAt: Date.now() });
      ctx.log.audit(r, 'b9.key_revoked', { key: b.key, reason: b.reason }, out.id);
      return { result: { key: b.key, revoked: true } };
    });
    ctx.route('GET', '/api/v1/b9/cap/keys/procedure', R, () =>
      textOut(
        'key-procedures.txt',
        Object.entries(KEYS)
          .map(
            ([k, [l, how]]) =>
              `${l} (${k})\n  Owner records who is accountable. Rotate every ${DAYS} days or at once after any suspected exposure.\n  Effect of rotating: ${how}\n  Revocation: mark revoked here with a reason, change the value where it is stored, then confirm the system works and record the rotation.\n`,
          )
          .join('\n'),
      ),
    );
  },
});
