// B6-063: a bulk export of personal or evidence data needs a request with a stated purpose, approval by a different administrator, a time limit, and can be downloaded once.
import crypto from 'node:crypto';
import { svc, act, get, kv, F, tbl, sha } from '../../../lib/b6.js';
const SCOPES = {
  attendance: ctx => ctx.db.t('attendance').all(),
  users: ctx =>
    ctx.db
      .t('users')
      .all()
      .map(u => ({ id: u.id, name: u.name, role: u.role, externalId: u.externalId })),
  audit: ctx => ctx.audit.read(),
  consents: ctx => ctx.db.t('consents').all(),
};
export default svc({
  id: 'dual-control-export',
  code: 'B6-063',
  group: 'admin6',
  order: 703,
  who: ['admin', 'auditor'],
  name: 'Dual-control bulk export: purpose, second approver, expiry, single download',
  closes: {
    'LC-509': ['B', 'Authorised bulk export with approval, expiry and one-time download, all in the ledger'],
  },
  summary:
    'Request a scope (attendance, users, audit, consents) with a purpose. A different administrator approves; the file is built when approved, expires after 24 h and downloads once. Its SHA-256 and the row count are in the ledger.',
  actions: [
    act('request', 'Request export', 'POST', '/api/v1/b6/admin/exports', kv(), {
      fields: [
        F.sel('scope', 'Data', Object.keys(SCOPES), 'attendance', { optional: false }),
        F.text('purpose', 'Purpose (10+ characters)', { optional: false }),
      ],
    }),
    get(
      'Requests',
      '/api/v1/b6/admin/exports',
      tbl('rows', 'id|Id', 'scope|Data', 'by|Requested by', 'purpose|Purpose', 'status|Status'),
      { auto: true },
    ),
    act('approve', 'Approve', 'POST', '/api/v1/b6/admin/exports/:id/approve', kv(), {
      fields: [F.text('id', 'Request id', { optional: false })],
    }),
    act('download', 'Download (once)', 'GET', '/api/v1/b6/admin/exports/:id/download', kv(), {
      fields: [F.text('id', 'Request id', { optional: false })],
    }),
  ],
  init(ctx) {
    const E = () => ctx.db.t('b6_exports_dc');
    const files = new Map();
    ctx.route(
      'POST',
      '/api/v1/b6/admin/exports',
      { need: 'any', roles: ['admin', 'auditor'], status: 201 },
      r => {
        const b = ctx.validate(r.body, {
          scope: 'enum:' + Object.keys(SCOPES).join('|'),
          purpose: 'str:10..300',
        });
        const x = E().insert({
          scope: b.scope,
          purpose: b.purpose,
          by: r.user.id,
          status: 'requested',
          at: Date.now(),
        });
        ctx.log.audit(r, 'b6.export.requested', { scope: b.scope, purpose: b.purpose }, x.id);
        return { id: x.id };
      },
    );
    ctx.route('GET', '/api/v1/b6/admin/exports', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      rows: E()
        .all()
        .slice(-100)
        .reverse()
        .map(x => ({
          id: x.id,
          scope: x.scope,
          by: ctx.kit.userName(x.by),
          purpose: x.purpose,
          status: x.status === 'approved' && x.expires < Date.now() ? 'expired' : x.status,
        })),
    }));
    ctx.route('POST', '/api/v1/b6/admin/exports/:id/approve', { need: 'admin' }, r => {
      const x = E().get(r.params.id);
      if (!x || x.status !== 'requested') throw new ctx.HttpError(404, 'no_pending_request');
      if (x.by === r.user.id) throw new ctx.HttpError(403, 'requester_cannot_approve');
      const rows = SCOPES[x.scope](ctx);
      const body = Buffer.from(
        JSON.stringify(
          { scope: x.scope, purpose: x.purpose, generatedAt: new Date().toISOString(), rows },
          null,
          1,
        ),
      );
      files.set(x.id, body);
      E().update(x.id, {
        status: 'approved',
        approvedBy: r.user.id,
        expires: Date.now() + 864e5,
        rows: rows.length,
        sha256: sha(body.toString('latin1')),
      });
      ctx.log.audit(
        r,
        'b6.export.approved',
        { scope: x.scope, rows: rows.length, sha256: sha(body.toString('latin1')), requestedBy: x.by },
        x.id,
      );
      return { status: 'approved', rows: rows.length };
    });
    ctx.route(
      'GET',
      '/api/v1/b6/admin/exports/:id/download',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const x = E().get(r.params.id);
        if (!x || x.status !== 'approved') throw new ctx.HttpError(404, 'not_available');
        if (x.by !== r.user.id) throw new ctx.HttpError(403, 'only_requester_may_download');
        if (x.expires < Date.now() || !files.has(x.id)) {
          E().update(x.id, { status: 'expired' });
          throw new ctx.HttpError(410, 'export_expired');
        }
        const b = files.get(x.id);
        files.delete(x.id);
        E().update(x.id, { status: 'downloaded', downloadedAt: Date.now() });
        ctx.log.audit(r, 'b6.export.downloaded', { scope: x.scope, sha256: x.sha256 }, x.id);
        return {
          __raw: {
            status: 200,
            body: b,
            headers: {
              'content-type': 'application/json',
              'content-disposition': `attachment; filename="export-${x.scope}-${x.id}.json"`,
            },
          },
        };
      },
    );
  },
});
