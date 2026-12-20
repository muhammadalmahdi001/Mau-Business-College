import { sha256, canonical } from '../core/util.js';
export default {
  id: 'attendance-engine',
  order: 55,
  codes: {
    'LC-209': ['B', 'Attendance record per scheduled student per actual session (finalised on session end)'],
    'LC-210': ['B', 'Admission timestamps from server events'],
    'LC-211': ['B', 'Departure timestamps'],
    'LC-214': ['B', 'Attendance duration from verified server-side events only'],
    'LC-215': ['B', 'Overlapping intervals merged: no double counting across devices'],
    'LC-216': ['B', 'Attendance timeline'],
    'LC-231': ['B', 'Calculation reproducible from preserved events (input hash returned)'],
  },
  init(ctx) {
    const START = ['admitted', 'reconnected', 'unsuspended', 'suspension_expired'],
      STOP = ['left', 'voluntary_left', 'timeout_left', 'removed', 'session_ended', 'disconnected'];
    const merge = iv => {
      iv.sort((a, b) => a[0] - b[0]);
      const out = [];
      for (const x of iv) {
        const l = out[out.length - 1];
        if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]);
        else out.push([...x]);
      }
      return out;
    };
    ctx.attendance = {
      compute(sid, uid, asOf = Date.now()) {
        const evs = ctx.db
          .t('mevents')
          .where(e => e.sessionId === sid && e.userId === uid)
          .sort((a, b) => a.ts - b.ts);
        const iv = [];
        let open = null;
        const timeline = [];
        const gaps = [];
        for (const e of evs) {
          if (START.includes(e.type) && open === null) {
            open = e.ts;
            if (e.type === 'reconnected') {
              const lastDisc = [...evs].reverse().find(x => x.type === 'disconnected' && x.ts < e.ts);
              if (lastDisc) gaps.push([lastDisc.ts, e.ts]);
            }
            timeline.push({ at: e.ts, event: e.type });
          } else if (STOP.includes(e.type) && open !== null) {
            iv.push([open, e.ts]);
            open = null;
            timeline.push({ at: e.ts, event: e.type });
          } else if (['multi_device_detected', 'removed', 'waiting_requested', 'rejected'].includes(e.type))
            timeline.push({ at: e.ts, event: e.type });
        }
        if (open !== null) iv.push([open, asOf]);
        const m = merge(iv);
        const attendedMs = m.reduce((a, x) => a + (x[1] - x[0]), 0);
        const gapMs = gaps.reduce((a, x) => a + (x[1] - x[0]), 0);
        return {
          userId: uid,
          firstAdmittedAt: m[0]?.[0] ?? null,
          lastDepartedAt: m.length && !open ? m[m.length - 1][1] : null,
          attendedMs,
          technicalGapMs: gapMs,
          gaps: gaps.length,
          intervals: m,
          timeline,
          multiDevice: evs.filter(e => e.type === 'multi_device_detected').length,
          disconnects: evs.filter(e => e.type === 'disconnected').length,
          inputHash: sha256(canonical(evs.map(e => [e.type, e.ts]))),
          asOf,
        };
      },
      finalize(session) {
        const cls = ctx.db.t('classes').get(session.classId);
        const roster = new Set([
          ...ctx.portal
            .cohortMembers(cls.cohortId)
            .map(x => ctx.identity.ensure(x)?.id)
            .filter(Boolean),
          ...ctx.db
            .t('memberships')
            .where(m => m.sessionId === session.id && m.role === 'student')
            .map(m => m.userId),
        ]);
        for (const uid of roster) {
          if (ctx.db.t('attendance').find(a => a.sessionId === session.id && a.userId === uid)) continue;
          const c = ctx.attendance.compute(session.id, uid, session.actualEnd || Date.now());
          ctx.db.t('attendance').insert({
            sessionId: session.id,
            userId: uid,
            computed: c,
            technicalStatus: ctx.attendanceStatus.derive(session, cls, c),
            officialStatus: null,
            state: 'pending_review',
          });
        }
      },
    };
    ctx.bus.on('session.state', ({ session, to }) => {
      if (to === 'ended') ctx.attendance.finalize(session);
    });
    ctx.route('GET', '/api/v1/sessions/:sid/attendance/timeline/:uid', { need: 'access' }, r => {
      if (r.params.uid !== r.user.id && !ctx.rbac.isStaff(r)) throw new ctx.HttpError(403, 'own_record_only');
      return ctx.attendance.compute(r.session.id, r.params.uid);
    });
  },
};
