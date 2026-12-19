// B9-113: expired recordings and chat are disposed of, held ones are kept, released ones follow, and every disposal is in the ledger (LC-605).
import fs from 'node:fs';
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b9.js';
export default drillSvc({
  id: 'retention-disposal-drill',
  code: 'B9-113',
  order: 2113,
  path: '/api/v1/b9/proof/retention-disposal',
  closes: {
    'LC-605': [
      'B',
      'Expired data disposed, legal-hold data kept, release makes it disposable, ledger entry per disposal',
    ],
  },
  name: 'Retention disposal drill: expired goes, held stays, released follows',
  summary:
    'Two drill classes ended long past the retention period, each with a complete recording file and a chat message. A legal hold is placed on the second. The admin retention run must dispose of the first recording (file gone, state disposed, chat text cleared) and skip the second (file kept). After the hold is released a second run must dispose of it too. Each disposal must be in the ledger.',
  async run(ctx, r, chk) {
    const A = drillLive(ctx, { students: [], title: 'DRILL retention A' }),
      B = drillLive(ctx, { students: [], title: 'DRILL retention B' });
    const adm = tokenFor(ctx, 'ADM001');
    const made = [];
    try {
      const old = Date.now() - 400 * 86400000;
      const setup = d => {
        ctx.db.t('sessions').update(d.session.id, {
          status: 'ended',
          actualStart: old,
          actualEnd: old + 3600000,
          plannedStart: old,
          plannedEnd: old + 3600000,
        });
        const rec = ctx.db.t('recordings').insert({
          sessionId: d.session.id,
          state: 'complete',
          startedBy: d.lead.id,
          sha256: 'drill',
          bytes: 5,
          file: 'drill',
        });
        fs.mkdirSync(ctx.recDir(rec.id), { recursive: true });
        fs.writeFileSync(ctx.recDir(rec.id) + '/0.bin', 'drill');
        const m = ctx.db.t('chat').insert({
          sessionId: d.session.id,
          userId: d.lead.id,
          name: 'Drill',
          role: 'trainer',
          kind: 'msg',
          text: 'drill retention text',
          ts: old,
        });
        made.push(rec.id);
        return { rec, m };
      };
      const a = setup(A),
        b = setup(B);
      const hold = await selfCall(ctx, adm, 'POST', '/api/v1/admin/legal-holds', {
        sessionId: B.session.id,
        reason: 'drill legal hold for retention test',
      });
      chk('legal hold placed on class B', 200, hold.status, hold.status === 200);
      const n0 = ctx.audit.read().length;
      const run1 = await selfCall(ctx, adm, 'POST', '/api/v1/admin/retention/run', {});
      chk('retention run answered 200', 200, run1.status, run1.status === 200);
      chk(
        'A: recording disposed',
        'disposed',
        ctx.db.t('recordings').get(a.rec.id).state,
        ctx.db.t('recordings').get(a.rec.id).state === 'disposed',
      );
      chk(
        'A: file removed',
        'gone',
        fs.existsSync(ctx.recDir(a.rec.id)) ? 'still there' : 'gone',
        !fs.existsSync(ctx.recDir(a.rec.id)),
      );
      chk(
        'A: chat text cleared',
        'purged',
        ctx.db.t('chat').get(a.m.id).purged ? 'purged' : 'kept',
        ctx.db.t('chat').get(a.m.id).purged === true,
      );
      chk(
        'B: held recording kept',
        'complete',
        ctx.db.t('recordings').get(b.rec.id).state,
        ctx.db.t('recordings').get(b.rec.id).state === 'complete',
      );
      chk(
        'B: held chat kept',
        'kept',
        ctx.db.t('chat').get(b.m.id).purged ? 'purged' : 'kept',
        !ctx.db.t('chat').get(b.m.id).purged,
      );
      const disp = ctx.audit
        .read()
        .slice(n0)
        .filter(e => e.type === 'recording.disposed');
      chk(
        'ledger has one disposal (A only)',
        1,
        disp.length,
        disp.length === 1 && disp[0].targetId === a.rec.id,
      );
      await selfCall(ctx, adm, 'POST', `/api/v1/admin/legal-holds/${hold.body?.hold?.id}/release`, {});
      await selfCall(ctx, adm, 'POST', '/api/v1/admin/retention/run', {});
      chk(
        'B disposed after the hold is released',
        'disposed',
        ctx.db.t('recordings').get(b.rec.id).state,
        ctx.db.t('recordings').get(b.rec.id).state === 'disposed',
      );
    } finally {
      for (const id of made) fs.rmSync(ctx.recDir(id), { recursive: true, force: true });
      for (const d of [A, B]) {
        ctx.db.t('sessions').update(d.session.id, { status: 'cancelled' });
        drillEnd(ctx, d.session.id);
      }
    }
  },
});
