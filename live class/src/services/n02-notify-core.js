import fs from 'node:fs';
import path from 'node:path';
export default {
  id: 'notification-core',
  order: 2,
  codes: {
    'LC-354': ['B', 'In-portal notifications (list/read)'],
    'LC-357': ['B', 'Delivery status recorded per channel'],
    'LC-359': ['B', 'Duplicate event processing cannot repeat a notification (dedupeKey)'],
    'LC-360': ['B', 'Notification preferences respected (mandatory types excepted)'],
    'LC-361': ['B', 'Sensitive details kept out of previews'],
    'LC-362': ['B', 'Template versions recorded'],
    'LC-355': ['P', 'Email via adapter; simulated outbox file', 'No SMTP/provider integrated'],
    'LC-496': ['P', 'Notification templates editable by admin', 'Versioning only; no preview/approval flow'],
  },
  init(ctx) {
    const MANDATORY = ['session.cancelled', 'session.rescheduled', 'attendance.dispute.decision'];
    const SENSITIVE = ['attendance.dispute', 'attendance.dispute.decision', 'admission.rejected'];
    const row =
      ctx.db.t('kv').get('templates') ||
      ctx.db.t('kv').insert({
        id: 'templates',
        v: {
          'session.scheduled': { v: 1, title: 'Class scheduled', body: '{{title}} is scheduled.' },
          'session.reminder': {
            v: 1,
            title: 'Class starting soon',
            body: '{{title}} starts in {{minutes}} minutes.',
          },
          'session.rescheduled': { v: 1, title: 'Class rescheduled', body: '{{title}} has moved.' },
          'session.cancelled': { v: 1, title: 'Class cancelled', body: '{{title}} was cancelled.' },
          'session.started': { v: 1, title: 'Class started', body: '{{title}} has started.' },
        },
      });
    const T = () => ctx.db.t('notifications');
    const outbox = path.join(ctx.cfg.dataDir, 'outbox');
    fs.mkdirSync(outbox, { recursive: true });
    ctx.jobs.handle('email', p => {
      if (process.env.LC_EMAIL_FAIL === '1') throw new Error('simulated_transient_failure');
      fs.appendFileSync(
        path.join(outbox, 'email.jsonl'),
        JSON.stringify({ ...p, sentAt: Date.now(), simulated: true }) + '\n',
      );
      T().update(p.notificationId, { emailStatus: 'delivered' });
    });
    const render = (tpl, vars) => ({
      title: tpl.title.replace(/{{(\w+)}}/g, (_, k) => vars[k] ?? ''),
      body: tpl.body.replace(/{{(\w+)}}/g, (_, k) => vars[k] ?? ''),
    });
    ctx.notify = (userIds, n) => {
      const out = [];
      for (const uid of new Set(userIds)) {
        if (n.dedupeKey && T().find(x => x.userId === uid && x.dedupeKey === n.dedupeKey)) continue;
        const u = ctx.db.t('users').get(uid);
        if (!u?.active) continue;
        const pref = ctx.db.t('notif_prefs').find(p => p.userId === uid);
        if (pref?.muted?.includes(n.type) && !MANDATORY.includes(n.type)) continue;
        const tpl = row.v[n.type];
        const body = tpl ? render(tpl, n.vars || {}) : { title: n.title, body: n.body };
        const sens = SENSITIVE.includes(n.type);
        const rec = T().insert({
          userId: uid,
          type: n.type,
          sessionId: n.sessionId || null,
          dedupeKey: n.dedupeKey || null,
          title: body.title,
          body: body.body,
          templateVersion: tpl?.v || null,
          read: false,
          channels: { portal: 'delivered', email: pref?.email === false ? 'skipped' : 'queued' },
        });
        if (pref?.email !== false) {
          const q = ctx.jobs.enqueue('email', {
            notificationId: rec.id,
            to: u.externalId,
            subject: sens ? 'MAU Business College Live Class: new notification' : body.title,
            preview: sens ? 'Open the portal to view details.' : body.body,
          });
          if (!q?.digested) T().update(rec.id, { emailStatus: 'queued' });
        }
        out.push(rec.id);
        ctx.bus.emit('notification.created', { id: rec.id, userId: uid, type: n.type });
      }
      return out;
    };
    ctx.audienceOf = (session, cls) => [
      ...new Set([
        ...ctx.portal
          .cohortMembers(cls.cohortId)
          .map(x => ctx.identity.ensure(x)?.id)
          .filter(Boolean),
        session.substituteLeadId || cls.leadId,
        ...cls.coIds,
        ...cls.assessorIds,
      ]),
    ];
    ctx.route('GET', '/api/v1/notifications', { need: 'any' }, r => ({
      notifications: T()
        .where(n => n.userId === r.user.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 100),
      unread: T().count(n => n.userId === r.user.id && !n.read),
    }));
    ctx.route('POST', '/api/v1/notifications/read', { need: 'any' }, r => {
      for (const n of T().where(n => n.userId === r.user.id && !n.read)) T().update(n.id, { read: true });
      return { ok: true };
    });
    ctx.route('PUT', '/api/v1/notifications/preferences', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { muted: 'arr:..20?', email: 'bool?' });
      const t = ctx.db.t('notif_prefs');
      const cur = t.find(p => p.userId === r.user.id);
      return {
        prefs: cur ? t.update(cur.id, b) : t.insert({ userId: r.user.id, ...b }),
        mandatory: MANDATORY,
      };
    });
    ctx.route('PUT', '/api/v1/admin/notification-templates/:type', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { title: 'str:3..100', body: 'str:3..400' });
      const cur = row.v[r.params.type];
      row.v[r.params.type] = { v: (cur?.v || 0) + 1, ...b };
      ctx.db.t('kv').update('templates', { v: row.v });
      ctx.log.audit(r, 'notification.template.changed', {
        type: r.params.type,
        version: row.v[r.params.type].v,
      });
      return { template: row.v[r.params.type] };
    });
  },
};
