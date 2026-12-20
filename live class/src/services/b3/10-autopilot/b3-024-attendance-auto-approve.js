// B3-024: after a grace period the system finalises clean attendance records that need no human judgement (disputes, corrections and "pending review" are never touched).
import { autoUi } from '../../../core/kit.js';
const DEF = { enabled: true, delayHours: 24 };
export default {
  id: 'attendance-auto-approve',
  order: 119.3,
  group: 'autopilot',
  codes: {
    'B3-024': [
      'B',
      'Attendance auto-approve: clean records finalised after a delay; disputes/corrections/review items excluded',
    ],
  },
  ui: autoUi('attendance-auto-approve', {
    title: 'Attendance auto-approve',
    summary:
      'N hours after a class ends, records whose technical status is clear (present/late/left early/absent) and that have no open dispute or pending correction become official. Anything ambiguous stays for the trainer.',
    def: DEF,
    labels: { enabled: 'Enabled', delayHours: 'Hours after class end' },
    rows: 'eligible',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'clean', label: 'Clean records' },
      { key: 'held', label: 'Held for human review' },
      { key: 'eligibleAt', label: 'Auto-approves at', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const split = s => {
      const rows = ctx.kit.attendanceOf(s.id).filter(a => a.state === 'pending_review');
      const held = new Set();
      for (const a of rows) {
        if (
          a.technicalStatus === 'pending_review' ||
          ctx.db.t('disputes').find(d => d.attendanceId === a.id && d.status === 'open') ||
          ctx.db.t('att_corrections').find(x => x.attendanceId === a.id && x.status === 'pending')
        )
          held.add(a.id);
      }
      return { clean: rows.filter(a => !held.has(a.id)), held: rows.filter(a => held.has(a.id)) };
    };
    ctx.kit.auto('attendance-auto-approve', DEF, {
      ranges: { delayHours: '0..720' },
      title: 'Attendance auto-approve',
      every: [
        300000,
        c => {
          if (!c.enabled) return { disabled: true };
          let n = 0;
          for (const s of ctx.kit.sessionsWhere(
            x => x.status === 'ended' && x.actualEnd && Date.now() - x.actualEnd >= c.delayHours * 3600000,
          )) {
            const { clean } = split(s);
            for (const a of clean) {
              ctx.db.t('attendance').update(a.id, {
                officialStatus: a.technicalStatus,
                state: 'final',
                approvedBy: 'system',
                approvedAt: Date.now(),
              });
              n++;
            }
            if (clean.length) {
              ctx.kit.audit(
                'attendance.auto_approved',
                { count: clean.length, delayHours: c.delayHours },
                { sessionId: s.id },
              );
              ctx.bus.emit('attendance.approved', { sessionId: s.id, count: clean.length });
            }
          }
          return { approved: n };
        },
      ],
      extra: (r, c) => ({
        eligible: ctx.kit
          .sessionsWhere(x => x.status === 'ended' && x.actualEnd && ctx.kit.mineOrAdmin(r, x))
          .map(s => {
            const p = split(s);
            return {
              title: ctx.kit.cls(s).title,
              clean: p.clean.length,
              held: p.held.length,
              eligibleAt: s.actualEnd + c.delayHours * 3600000,
            };
          })
          .filter(x => x.clean || x.held),
      }),
    });
  },
};
