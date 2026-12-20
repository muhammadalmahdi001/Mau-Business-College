import fs from 'node:fs';
export default {
  id: 'retention-legal-hold',
  order: 52,
  codes: {
    'LC-269': ['B', 'Retention schedule with approved disposal of recordings (ledger keeps disposal event)'],
    'LC-270': ['B', 'Legal holds suspend routine deletion'],
    'LC-503': ['B', 'Admins manage legal holds and retention runs'],
    'LC-289': ['B', 'Export/download/deletion/retention/legal-hold actions recorded'],
    'LC-341': ['P', 'Chat text purged after retention period', 'Uploaded-file retention not yet applied'],
    'LC-276': [
      'P',
      'Retention for recordings and chat metadata separate',
      'Transcripts/audio-only not separately retained yet',
    ],
    'LC-401': [
      'P',
      'Retention/disposal policy via class policy.retentionDays',
      'Data-subject workflows (LC-400) not built',
    ],
  },
  init(ctx) {
    const held = sid => !!ctx.db.t('legal_holds').find(h => h.sessionId === sid && !h.releasedAt);
    ctx.route('POST', '/api/v1/admin/legal-holds', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { sessionId: 'str:1..64', reason: 'str:10..300' });
      if (!ctx.db.t('sessions').get(b.sessionId)) throw new ctx.HttpError(404, 'session_not_found');
      const h = ctx.db.t('legal_holds').insert({ ...b, placedBy: r.user.id });
      ctx.audit.append({
        type: 'legal_hold.placed',
        sessionId: b.sessionId,
        actorId: r.user.id,
        actorRole: 'admin',
        payload: { reason: b.reason },
      });
      return { hold: h };
    });
    ctx.route('POST', '/api/v1/admin/legal-holds/:id/release', { need: 'admin' }, r => {
      const h = ctx.db.t('legal_holds').get(r.params.id);
      if (!h || h.releasedAt) throw new ctx.HttpError(404, 'no_active_hold');
      ctx.db.t('legal_holds').update(h.id, { releasedAt: Date.now(), releasedBy: r.user.id });
      ctx.audit.append({
        type: 'legal_hold.released',
        sessionId: h.sessionId,
        actorId: r.user.id,
        actorRole: 'admin',
        payload: {},
      });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/admin/legal-holds', { need: 'admin' }, () => ({
      holds: ctx.db.t('legal_holds').all(),
    }));
    const run = (by = 'system') => {
      let rec = 0,
        chat = 0,
        skipped = 0;
      const now = Date.now();
      for (const x of ctx.db
        .t('recordings')
        .where(x => ['complete', 'incomplete', 'failed', 'interrupted'].includes(x.state))) {
        const s = ctx.db.t('sessions').get(x.sessionId),
          c = ctx.db.t('classes').get(s.classId);
        const age = now - (s.actualEnd || s.plannedEnd);
        if (age < c.policy.retentionDays * 86400000) continue;
        if (held(s.id)) {
          skipped++;
          continue;
        }
        try {
          fs.rmSync(ctx.recDir(x.id), { recursive: true, force: true });
        } catch {}
        ctx.db.t('recordings').update(x.id, { state: 'disposed', file: null, disposedAt: now });
        ctx.audit.append({
          type: 'recording.disposed',
          sessionId: s.id,
          actorId: by,
          targetId: x.id,
          payload: { sha256: x.sha256 },
        });
        rec++;
      }
      for (const m of ctx.db.t('chat').where(m => !m.purged && m.text)) {
        const s = ctx.db.t('sessions').get(m.sessionId);
        if (!s || s.status !== 'ended' || held(s.id)) continue;
        const c = ctx.db.t('classes').get(s.classId);
        if (now - s.actualEnd > c.policy.retentionDays * 86400000) {
          ctx.db.t('chat').update(m.id, { text: '', purged: true });
          chat++;
        }
      }
      if (rec || chat)
        ctx.audit.append({
          type: 'retention.run',
          actorId: by,
          payload: { recordings: rec, chat, heldSkipped: skipped },
        });
      return { recordings: rec, chat, heldSkipped: skipped };
    };
    ctx.route('POST', '/api/v1/admin/retention/run', { need: 'admin' }, r => run(r.user.id));
    const t = setInterval(() => run(), 6 * 3600 * 1000);
    t.unref();
    ctx.timers.push(t);
  },
};
