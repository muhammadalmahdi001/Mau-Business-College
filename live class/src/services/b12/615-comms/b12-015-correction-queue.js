// B12-015 (LC-463): the trainer's side of attendance corrections. A trainer submits one or many corrections for approval (the approval rule — somebody else must approve — is unchanged), sees every correction they submitted with its decision, withdraws one that is still pending, and is told when an administrator decides.
import { multi, sget, act } from '../../../lib/b12.js';
export default multi({
  id: 'correction-queue',
  code: 'B12-015',
  group: 'comms12',
  order: 6015,
  scope: 'session',
  who: ['staff'],
  st: 'B',
  closes: {
    'LC-463': [
      'B',
      'Trainers submit attendance corrections (single or batch) for administrator approval, track their decisions, withdraw pending ones and are notified of the outcome; the approver can never be the submitter',
    ],
  },
  name: 'Attendance corrections: submit, track, withdraw',
  summary:
    'Submit up to 50 corrections for a class at once (each needs a reason of 10+ characters). Administrators are notified that approvals are waiting. “My corrections” lists everything you submitted with the decision and the approver’s note; a pending one can be withdrawn. When a decision is made you get a notification.',
  actions: [
    sget(
      'Corrections of this class',
      '/api/v1/sessions/:sid/b12/corrections',
      {
        type: 'table',
        path: 'corrections',
        columns: ['userName', 'fromStatus', 'toStatus', 'status', 'reason', 'decisionNote'],
      },
      { who: ['staff'], auto: true },
    ),
    act(
      'bulk',
      'Submit corrections',
      'POST',
      '/api/v1/sessions/:sid/b12/corrections/bulk',
      { type: 'kv' },
      { who: ['staff'], fields: [{ name: 'items', type: 'json', label: 'List of {userId, to, reason}' }] },
    ),
    act(
      'withdraw',
      'Withdraw',
      'POST',
      '/api/v1/sessions/:sid/b12/corrections/:id/withdraw',
      { type: 'kv' },
      { who: ['staff'] },
    ),
    sget(
      'My submitted corrections',
      '/api/v1/b12/corrections/mine',
      {
        type: 'table',
        path: 'corrections',
        columns: ['sessionTitle', 'userName', 'toStatus', 'status', 'decisionNote'],
      },
      { who: ['staff', 'admin'], auto: true },
    ),
  ],
  routes(ctx) {
    const C = () => ctx.db.t('att_corrections');
    const STATES = ['present', 'late', 'left_early', 'excused', 'absent'];
    const N = () => ctx.db.t('b12_correction_notified');
    const view = c => {
      const u = ctx.db.t('users').get(c.userId);
      const s = ctx.db.t('sessions').get(c.sessionId);
      const cl = s && ctx.db.t('classes').get(s.classId);
      return {
        id: c.id,
        sessionId: c.sessionId,
        sessionTitle: cl?.title || null,
        userId: c.userId,
        userName: u?.name || null,
        fromStatus: c.fromStatus,
        toStatus: c.toStatus,
        reason: c.reason,
        status: c.status,
        submittedAt: c.createdAt,
        decidedAt: c.decidedAt || null,
        decisionNote: c.decisionNote || null,
        withdrawnAt: c.withdrawnAt || null,
      };
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b12/corrections', { need: 'staff' }, r => ({
      corrections: C()
        .where(c => c.sessionId === r.session.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(view),
    }));
    ctx.route('GET', '/api/v1/b12/corrections/mine', { need: 'any', roles: ['trainer', 'admin'] }, r => ({
      corrections: C()
        .where(c => c.submittedBy === r.user.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 200)
        .map(view),
      pending: C().count(c => c.submittedBy === r.user.id && c.status === 'pending'),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b12/corrections/bulk', { need: 'staff', status: 201 }, r => {
      const b = ctx.validate(r.body, { items: 'arr:1..50' });
      const plan = [];
      const seen = new Set();
      b.items.forEach((it, i) => {
        const err = m => {
          throw new ctx.HttpError(400, 'bad_item', { index: i, why: m });
        };
        if (!it || typeof it !== 'object') err('not_an_object');
        if (typeof it.userId !== 'string') err('userId_required');
        if (!STATES.includes(it.to)) err('invalid_status');
        if (typeof it.reason !== 'string' || it.reason.trim().length < 10 || it.reason.length > 400)
          err('reason_10_to_400_characters');
        if (seen.has(it.userId)) err('duplicate_person');
        seen.add(it.userId);
        const a = ctx.db.t('attendance').find(x => x.sessionId === r.session.id && x.userId === it.userId);
        if (!a) err('no_attendance_record_for_this_person');
        if (C().find(c => c.attendanceId === a.id && c.status === 'pending'))
          err('already_has_a_pending_correction');
        plan.push({ a, it });
      });
      const out = plan.map(({ a, it }) => {
        const c = C().insert({
          sessionId: r.session.id,
          attendanceId: a.id,
          userId: it.userId,
          kind: 'correction',
          fromStatus: ctx.attendanceStatus.effective(a) || a.technicalStatus,
          toStatus: it.to,
          reason: it.reason.trim(),
          submittedBy: r.user.id,
          status: 'pending',
        });
        ctx.log.audit(
          r,
          'attendance.correction.submitted',
          { from: c.fromStatus, to: it.to, reason: c.reason, kind: 'correction', batch: true },
          c.id,
        );
        return view(c);
      });
      const admins = ctx.kit.adminIds().filter(id => id !== r.user.id);
      if (admins.length)
        ctx.notify(admins, {
          type: 'attendance.correction.pending',
          title: 'Attendance corrections waiting',
          body: `${out.length} correction(s) for "${r.cls.title}" need approval.`,
          sessionId: r.session.id,
          dedupeKey: 'b12corr:' + r.session.id + ':' + out[0].id,
        });
      return { submitted: out.length, corrections: out };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b12/corrections/:id/withdraw', { need: 'staff' }, r => {
      const c = C().get(r.params.id);
      if (!c || c.sessionId !== r.session.id) throw new ctx.HttpError(404, 'correction_not_found');
      if (c.submittedBy !== r.user.id && r.user.role !== 'admin')
        throw new ctx.HttpError(403, 'only_the_submitter_can_withdraw');
      if (c.status !== 'pending') throw new ctx.HttpError(409, 'already_decided');
      C().update(c.id, { status: 'withdrawn', withdrawnAt: Date.now() });
      ctx.log.audit(r, 'attendance.correction.withdrawn', { reason: c.reason }, c.id);
      return { correction: view(C().get(c.id)) };
    });
    const notifyDecisions = () => {
      let n = 0;
      for (const c of C().where(x => ['approved', 'rejected'].includes(x.status))) {
        if (N().find(x => x.correctionId === c.id)) continue;
        N().insert({ correctionId: c.id, at: Date.now() });
        const u = ctx.db.t('users').get(c.userId);
        ctx.notify([c.submittedBy], {
          type: 'attendance.correction.decided',
          title: `Correction ${c.status}`,
          body: `${u?.name || 'A student'}: ${c.fromStatus} → ${c.toStatus} was ${c.status}${c.decisionNote ? ' (' + c.decisionNote + ')' : ''}.`,
          sessionId: c.sessionId,
          dedupeKey: 'b12corrd:' + c.id,
        });
        n++;
      }
      return n;
    };
    ctx.b12 = Object.assign(ctx.b12 || {}, { corrections: { notifyDecisions } });
    ctx.kit.every('b12-correction-decision-notices', 30000, notifyDecisions, {
      name: 'Tell trainers about correction decisions',
    });
  },
});
