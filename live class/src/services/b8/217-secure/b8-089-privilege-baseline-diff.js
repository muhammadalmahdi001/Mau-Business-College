// B8-089: current roles and active flags compared with an approved baseline; a baseline only becomes approved when a second admin signs it.
import { multi, sget, act } from '../../../lib/b8.js';
const RANK = { student: 0, support: 1, trainer: 2, auditor: 3, admin: 4 };
export const snap = ctx =>
  Object.fromEntries(
    ctx.db
      .t('users')
      .all()
      .map(u => [u.id, { role: u.role, active: !!u.active, name: u.name }]),
  );
export const diff = (base, cur) => {
  const rows = [];
  for (const [id, c] of Object.entries(cur)) {
    const b = base[id];
    if (!b)
      rows.push({
        userId: id,
        name: c.name,
        change: 'new account',
        from: '—',
        to: c.role + (c.active ? '' : ' (inactive)'),
        severity: (RANK[c.role] ?? 0) >= 2 ? 'review' : 'info',
      });
    else {
      if (b.role !== c.role)
        rows.push({
          userId: id,
          name: c.name,
          change: (RANK[c.role] ?? 0) > (RANK[b.role] ?? 0) ? 'elevation' : 'reduction',
          from: b.role,
          to: c.role,
          severity: (RANK[c.role] ?? 0) > (RANK[b.role] ?? 0) ? 'high' : 'info',
        });
      if (!b.active && c.active)
        rows.push({
          userId: id,
          name: c.name,
          change: 'reactivated',
          from: 'inactive',
          to: c.role,
          severity: (RANK[c.role] ?? 0) >= 2 ? 'review' : 'info',
        });
    }
  }
  for (const [id, b] of Object.entries(base))
    if (!cur[id])
      rows.push({ userId: id, name: b.name, change: 'removed', from: b.role, to: '—', severity: 'info' });
  return rows.sort(
    (a, b) => ['high', 'review', 'info'].indexOf(a.severity) - ['high', 'review', 'info'].indexOf(b.severity),
  );
};
export default multi({
  id: 'privilege-baseline-diff',
  code: 'B8-089',
  group: 'secure8',
  order: 1605,
  who: ['admin'],
  name: 'Privilege baseline diff: role changes since the last two-admin approval',
  summary:
    'An admin proposes the current roles as a baseline; a different admin approves it (the same admin cannot approve their own proposal). The diff then lists every role elevation (high), new or reactivated staff-level account (review) and reduction or removal (info) since the approved baseline. Without an approved baseline the diff says so and lists nothing.',
  actions: [
    sget(
      'Changes since baseline',
      '/api/v1/b8/secure/privilege-diff',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Account' },
          { key: 'change', label: 'Change' },
          { key: 'from', label: 'From' },
          { key: 'to', label: 'To' },
          { key: 'severity', label: 'Severity' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'propose',
      'Propose current roles as baseline',
      'POST',
      '/api/v1/b8/secure/privilege-diff/propose',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [] },
    ),
    act(
      'approve',
      'Approve the proposal',
      'POST',
      '/api/v1/b8/secure/privilege-diff/approve',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [], confirm: 'Approve the proposed baseline?' },
    ),
  ],
  routes(ctx) {
    const KV = () => ctx.db.t('kv');
    const get = () => KV().get('b8:privbase')?.v || {};
    const put = v => {
      if (KV().get('b8:privbase')) KV().update('b8:privbase', { v });
      else KV().insert({ id: 'b8:privbase', v });
    };
    ctx.route('GET', '/api/v1/b8/secure/privilege-diff', { need: 'admin' }, () => {
      const s = get();
      if (!s.approved) return { rows: [], summary: 'No approved baseline yet.', pending: !!s.pending };
      const rows = diff(s.approved, snap(ctx));
      return {
        rows,
        summary: `${rows.length} change(s) since the baseline approved by ${ctx.kit.userName(s.approvedBy)}.`,
        pending: !!s.pending,
      };
    });
    ctx.route('POST', '/api/v1/b8/secure/privilege-diff/propose', { need: 'admin' }, r => {
      const s = get();
      put({ ...s, pending: snap(ctx), proposedBy: r.user.id, proposedAt: Date.now() });
      ctx.log.audit(r, 'b8.privilege_baseline_proposed', {});
      return { result: { proposed: true } };
    });
    ctx.route('POST', '/api/v1/b8/secure/privilege-diff/approve', { need: 'admin' }, r => {
      const s = get();
      if (!s.pending) throw new ctx.HttpError(409, 'nothing_proposed');
      if (s.proposedBy === r.user.id) throw new ctx.HttpError(403, 'second_admin_required');
      put({ approved: s.pending, approvedBy: r.user.id, approvedAt: Date.now(), proposedBy: s.proposedBy });
      ctx.log.audit(r, 'b8.privilege_baseline_approved', { proposedBy: s.proposedBy });
      return { result: { approved: true } };
    });
  },
});
