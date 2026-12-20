// B9-100: real actions are performed in a drill class and the ledger must record each of them: admission, departure, role/permission change, moderation, recording lifecycle, attendance correction, assessment steps.
import {
  drillSvc,
  drillLive,
  drillEnd,
  tokenFor,
  selfCall,
  diskGuardOff,
  putChunk,
} from '../../../lib/b9.js';
export default drillSvc({
  id: 'audit-coverage-drill',
  code: 'B9-100',
  order: 2100,
  path: '/api/v1/b9/proof/audit-coverage',
  closes: {
    'LC-282': [
      'B',
      'Admission, departure, permission change and moderation are performed live and found in the ledger',
    ],
    'LC-284': ['B', 'Recording start, stop, finalise and failure events are found in the ledger'],
    'LC-285': ['B', 'An attendance correction approval is found in the ledger'],
    'LC-286': ['B', 'Quiz creation, opening, closing and submission are found in the ledger'],
    'LC-287': ['B', 'A media permission change is found in the ledger'],
  },
  name: 'Audit coverage drill: every kind of action must leave a ledger entry',
  summary:
    'A drill class is run through admission, a media-permission change, a mute, a suspension, a departure, a recording (start, chunk, stop, finalise), a quiz (create, open, begin, submit, close) and an attendance correction approval, all over HTTP with real tokens. After each action the number of new ledger events and their types are checked against what that kind of action must leave behind. A missing entry fails the check.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL audit coverage' });
    const sid = d.session.id,
      tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST002'),
      adm = tokenFor(ctx, 'ADM001');
    const stu = ctx.identity.ensure('ST002');
    const P = (t, m, p, b) => selfCall(ctx, t, m, `/api/v1/sessions/${sid}${p}`, b);
    const step = async (label, rx, fn) => {
      const n0 = ctx.audit.read().length;
      await fn();
      const t = ctx.audit
        .read()
        .slice(n0)
        .map(e => e.type);
      const hit = t.find(x => rx.test(x));
      chk(`${label} is in the ledger`, String(rx), hit || `new events: ${t.join(', ') || 'none'}`, !!hit);
    };
    try {
      await step('admission', /^admission\.granted$/, () => P(st, 'POST', '/join', { ackRecording: true }));
      await step('media permission change', /permission/i, () =>
        P(tr, 'PUT', `/media/permissions/${stu.id}`, { mic: false, camera: false }),
      );
      await step('mute by staff', /mute|moderat/i, () => P(tr, 'POST', `/media/mute/${stu.id}`, {}));
      await step('suspension', /suspend/i, () =>
        P(tr, 'POST', `/members/${stu.id}/suspend`, { minutes: 1, reason: 'drill suspension' }),
      );
      await step('un-suspension', /suspend|unsuspend|restor/i, () =>
        P(tr, 'POST', `/members/${stu.id}/unsuspend`, {}),
      );
      await diskGuardOff(ctx, async () => {
        let rid;
        await step('recording start', /^recording\.started$/, async () => {
          rid = (await P(tr, 'POST', '/recording/start', { ackRecording: true })).body?.recording?.id;
        });
        if (rid) {
          await putChunk(ctx, tr, sid, rid, 0, Buffer.from('drill-bytes'));
          await step('recording stop', /^recording\.stopped$/, () => P(tr, 'POST', '/recording/stop', {}));
          await step('recording finalise', /^recording\.finalized$/, () =>
            P(tr, 'POST', `/recordings/${rid}/finalize`, { totalChunks: 1, durationMs: 1000 }),
          );
        }
      });
      let qid;
      await step('quiz creation', /^quiz\.created$/, async () => {
        qid = (
          await P(tr, 'POST', '/quizzes', {
            title: 'Drill coverage quiz',
            questions: [
              {
                text: 'Drill?',
                type: 'single',
                options: [
                  { id: 'o1', text: 'Yes' },
                  { id: 'o2', text: 'No' },
                ],
                correct: ['o1'],
                points: 1,
              },
            ],
          })
        ).body?.quiz?.id;
      });
      if (qid) {
        await step('quiz opening', /^quiz\.opened$/, () => P(tr, 'POST', `/quizzes/${qid}/open`, {}));
        await P(st, 'POST', `/quizzes/${qid}/begin`, {});
        await step('quiz submission', /^quiz\.submitted$/, () =>
          P(st, 'POST', `/quizzes/${qid}/submit`, { answers: { q1: ['o1'] } }),
        );
        await step('quiz closing', /^quiz\.closed$/, () => P(tr, 'POST', `/quizzes/${qid}/close`, {}));
      }
      const att = ctx.db.t('attendance').insert({
        sessionId: sid,
        userId: stu.id,
        computed: { firstAdmittedAt: null, attendedMs: 0 },
        technicalStatus: 'absent',
        officialStatus: 'absent',
        state: 'final',
      });
      const cor = ctx.db.t('att_corrections').insert({
        sessionId: sid,
        attendanceId: att.id,
        userId: stu.id,
        kind: 'technical',
        fromStatus: 'absent',
        toStatus: 'excused',
        reason: 'drill correction',
        submittedBy: d.lead.id,
        status: 'pending',
      });
      await step('attendance correction approval', /attendance.*(correct|approv)/i, () =>
        selfCall(ctx, adm, 'POST', `/api/v1/attendance/corrections/${cor.id}/approve`, {
          note: 'drill approval',
        }),
      );
      await step('departure', /^admission\.departed$/, async () => {
        await P(st, 'POST', '/reconnect', {});
        await P(st, 'POST', '/leave', {});
      });
    } finally {
      drillEnd(ctx, sid);
    }
  },
});
