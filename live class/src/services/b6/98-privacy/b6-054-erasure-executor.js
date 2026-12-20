// B6-054: carries out an approved erasure request: personal text is blanked, telemetry and notifications deleted, the account anonymised and deactivated; academic and evidence records are kept and listed as exceptions.
import { svc, act, kv, F } from '../../../lib/b6.js';
export default svc({
  id: 'erasure-executor',
  code: 'B6-054',
  group: 'privacy6',
  order: 691,
  who: ['admin'],
  name: 'Erasure executor: approved erasure requests carried out and reported',
  closes: {
    'LC-400': ['B', 'Erasure requests are executed by code, with held records skipped and exceptions listed'],
  },
  summary:
    'Runs only on an erasure request an administrator has marked “fulfilled”-pending (status in_review). It blanks chat and question text, deletes notifications, preferences, quality and media events and private notes, anonymises the account name and deactivates it. Attendance, quiz attempts, consent notices and the ledger are retained as institutional or evidence records; classes under legal hold are skipped entirely. The counts go back into the request.',
  actions: [
    act('run', 'Execute erasure', 'POST', '/api/v1/b6/privacy/erase', kv(), {
      fields: [
        F.text('requestId', 'Privacy request id', { optional: false }),
        F.text('confirm', 'Type ERASE to confirm', { optional: false }),
      ],
      confirm: 'Erase this person’s personal content? This cannot be undone.',
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b6/privacy/erase', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { requestId: 'str:1..64', confirm: 'str:1..10' });
      if (b.confirm !== 'ERASE') throw new ctx.HttpError(400, 'type_ERASE_to_confirm');
      const D = ctx.db.t('dsr');
      const d = D.get(b.requestId);
      if (!d || d.kind !== 'erasure') throw new ctx.HttpError(404, 'no_erasure_request');
      if (d.status !== 'in_review') throw new ctx.HttpError(409, 'request_must_be_in_review');
      const u = ctx.db.t('users').get(d.userId);
      if (!u) throw new ctx.HttpError(404, 'user_not_found');
      const T = n => ctx.db.t(n);
      const held = sid => !!T('legal_holds').find(h => h.sessionId === sid && !h.releasedAt);
      const c = {
        chatBlanked: 0,
        questionsBlanked: 0,
        notificationsDeleted: 0,
        telemetryDeleted: 0,
        notesDeleted: 0,
        skippedHeld: 0,
      };
      for (const m of T('chat').where(x => x.userId === u.id && x.text)) {
        if (held(m.sessionId)) {
          c.skippedHeld++;
          continue;
        }
        T('chat').update(m.id, { text: '', purged: true, name: 'Erased user' });
        c.chatBlanked++;
      }
      for (const q of T('questions').where(x => x.userId === u.id && x.text)) {
        if (held(q.sessionId)) {
          c.skippedHeld++;
          continue;
        }
        T('questions').update(q.id, { text: '' });
        c.questionsBlanked++;
      }
      for (const n of T('notifications').where(x => x.userId === u.id)) {
        T('notifications').remove(n.id);
        c.notificationsDeleted++;
      }
      for (const x of T('notif_prefs').where(p => p.userId === u.id)) T('notif_prefs').remove(x.id);
      for (const tn of ['quality', 'media_events'])
        for (const x of T(tn).where(y => y.userId === u.id && !held(y.sessionId))) {
          T(tn).remove(x.id);
          c.telemetryDeleted++;
        }
      for (const x of T('private_notes').where(p => p.userId === u.id)) {
        T('private_notes').remove(x.id);
        c.notesDeleted++;
      }
      for (const m of T('memberships').where(x => x.userId === u.id))
        T('memberships').update(m.id, { displayName: 'Erased user' });
      T('users').update(u.id, { name: 'Erased user', active: false, erasedAt: Date.now() });
      const retained = ['attendance records', 'quiz attempts', 'notice acknowledgements', 'audit ledger'];
      D.update(d.id, {
        status: 'fulfilled',
        decidedBy: r.user.id,
        decidedAt: Date.now(),
        note: 'Executed by B6-054',
        erasure: { ...c, retained },
      });
      ctx.log.audit(r, 'b6.erasure.executed', { ...c, retained }, d.id);
      return { ...c, retained };
    });
  },
});
