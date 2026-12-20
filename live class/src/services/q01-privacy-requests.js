export default {
  id: 'privacy-requests',
  order: 66,
  codes: {
    'LC-400': [
      'P',
      'Data-subject requests: submit, route to admin, 30-day deadline, access export, decision recorded',
      'Erasure/rectification are recorded decisions, not automated; ledger entries are retained by design',
    ],
  },
  init(ctx) {
    const D = () => ctx.db.t('dsr');
    ctx.route('POST', '/api/v1/privacy/requests', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        kind: 'enum:access|erasure|rectification|restriction',
        details: 'str:0..1000?',
      });
      const d = D().insert({
        userId: r.user.id,
        kind: b.kind,
        details: b.details || '',
        status: 'received',
        dueAt: Date.now() + 30 * 86400000,
      });
      ctx.log.audit(r, 'dsr.received', { kind: b.kind }, d.id);
      return { request: d };
    });
    ctx.route('GET', '/api/v1/privacy/requests', { need: 'any' }, r => ({
      requests: D()
        .where(d => r.user.role === 'admin' || d.userId === r.user.id)
        .map(d => ({ ...d, name: ctx.db.t('users').get(d.userId)?.name })),
    }));
    ctx.route('POST', '/api/v1/admin/privacy/requests/:id/decide', { need: 'admin' }, r => {
      const d = D().get(r.params.id);
      if (!d || ['fulfilled', 'rejected'].includes(d.status)) throw new ctx.HttpError(404, 'no_open_request');
      const b = ctx.validate(r.body, { decision: 'enum:fulfilled|rejected|in_review', note: 'str:5..500' });
      D().update(d.id, { status: b.decision, decidedBy: r.user.id, decidedAt: Date.now(), note: b.note });
      ctx.log.audit(r, 'dsr.decided', { decision: b.decision, kind: d.kind }, d.id);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/admin/privacy/requests/:id/export', { need: 'admin' }, r => {
      const d = D().get(r.params.id);
      if (!d || d.kind !== 'access') throw new ctx.HttpError(404, 'no_access_request');
      const u = d.userId;
      const T = n => ctx.db.t(n);
      const data = {
        user: ctx.identity.publicView(T('users').get(u)),
        memberships: T('memberships').where(m => m.userId === u),
        attendance: T('attendance')
          .where(a => a.userId === u)
          .map(a => ({ sessionId: a.sessionId, status: a.officialStatus || a.technicalStatus })),
        chat: T('chat')
          .where(m => m.userId === u && m.kind !== 'private')
          .map(m => ({ sessionId: m.sessionId, ts: m.ts, text: m.text })),
        pollResponses: T('poll_responses').where(x => x.userId === u).length,
        notices: T('consents').where(c => c.userId === u),
        feedback: T('feedback').where(f => f.userId === u),
        note: 'Anonymous poll responses and the audit ledger are not included; ledger entries are retained for integrity.',
      };
      ctx.log.audit(r, 'dsr.exported', {}, d.id);
      return {
        __raw: {
          body: JSON.stringify(data, null, 1),
          headers: {
            'content-type': 'application/json',
            'content-disposition': 'attachment; filename="data-export.json"',
          },
        },
      };
    });
  },
};
