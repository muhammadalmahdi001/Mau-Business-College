// B3-058: for late/absent/left-early records, looks for connection trouble (disconnect events, failed media states) around the missed minutes and proposes a correction for a human to approve. Never changes a record by itself.
export default {
  id: 'tech-gap-excusal-suggester',
  order: 133,
  group: 'attendance',
  codes: {
    'B3-058': ['B', 'Tech-gap excusal suggester: evidence-based correction proposals (human approves)'],
  },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Tech-gap excusal suggester',
    summary:
      'Evidence = disconnect/reconnect events and failed media states within 10 minutes of the missed time. Proposals use the normal correction workflow, which needs a second approver.',
    actions: [
      {
        id: 'run',
        label: 'Find candidates',
        method: 'GET',
        path: '/api/v1/sessions/:sid/attendance/tech-excusals',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'candidates',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'status', label: 'Status' },
            { key: 'evidence', label: 'Evidence', fmt: 'json' },
            { key: 'strength', label: 'Strength' },
          ],
        },
      },
      {
        id: 'submit',
        label: 'Submit correction proposal',
        method: 'POST',
        path: '/api/v1/sessions/:sid/attendance/tech-excusals/submit',
        fields: [
          { name: 'userId', label: 'Student', ref: 'students' },
          {
            name: 'toStatus',
            label: 'Proposed status',
            type: 'select',
            options: ['present', 'late', 'excused'],
            default: 'excused',
          },
        ],
        confirm: 'Submit this for admin approval?',
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const W = 10 * 60000;
    const find = s => {
      const rows = ctx.kit.attendanceOf(s.id),
        out = [];
      for (const a of rows) {
        const st = ctx.kit.statusOf(a);
        if (!['late', 'absent', 'left_early'].includes(st) || a.officialStatus) continue;
        const c = a.computed,
          ev = [];
        const lo =
            st === 'late'
              ? s.plannedStart - W
              : st === 'left_early'
                ? (c.lastDepartedAt || s.plannedEnd) - W
                : s.plannedStart - W,
          hi =
            st === 'late'
              ? (c.firstAdmittedAt || s.plannedStart) + W
              : st === 'left_early'
                ? s.plannedEnd + W
                : (s.actualStart || s.plannedStart) + 30 * 60000;
        for (const e of ctx.db
          .t('mevents')
          .where(
            e =>
              e.sessionId === s.id &&
              e.userId === a.userId &&
              ['disconnected', 'reconnected', 'multi_device_detected'].includes(e.type) &&
              e.ts >= lo &&
              e.ts <= hi,
          ))
          ev.push(e.type);
        for (const m of ctx.db
          .t('media_events')
          .where(
            m =>
              m.sessionId === s.id &&
              m.userId === a.userId &&
              ['failed', 'disconnected'].includes(m.state) &&
              m.ts >= lo &&
              m.ts <= hi,
          ))
          ev.push('media_' + m.state);
        for (const q of ctx.db
          .t('quality')
          .where(
            q =>
              q.sessionId === s.id && q.userId === a.userId && q.tier === 'poor' && q.ts >= lo && q.ts <= hi,
          ))
          ev.push('poor_quality');
        if (c.technicalGapMs > 0 && st !== 'absent') ev.push(`gap ${Math.round(c.technicalGapMs / 1000)}s`);
        if (ev.length)
          out.push({
            userId: a.userId,
            attendanceId: a.id,
            name: ctx.kit.userName(a.userId),
            status: st,
            evidence: [...new Set(ev)],
            strength: ev.length >= 3 ? 'strong' : ev.length === 2 ? 'moderate' : 'weak',
          });
      }
      return out;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/attendance/tech-excusals', { need: 'staff' }, r => {
      ctx.kit.need(r.session.status === 'ended', 409, 'session_not_ended');
      ctx.kit.audit(
        'attendance.tech_excusal_viewed',
        {},
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return { candidates: find(r.session) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/attendance/tech-excusals/submit', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..64', toStatus: 'enum:present|late|excused' });
      const c = find(r.session).find(x => x.userId === b.userId);
      if (!c) throw new ctx.HttpError(404, 'no_evidence_for_student');
      const rec = ctx.db.t('att_corrections').insert({
        sessionId: r.session.id,
        attendanceId: c.attendanceId,
        userId: b.userId,
        kind: 'technical',
        fromStatus: c.status,
        toStatus: b.toStatus,
        reason: `Technical evidence (${c.strength}): ${c.evidence.join(', ')}`,
        submittedBy: r.user.id,
        status: 'pending',
      });
      ctx.log.audit(
        r,
        'attendance.correction.submitted',
        { from: c.status, to: b.toStatus, kind: 'technical', via: 'tech-gap-suggester' },
        rec.id,
      );
      return { correction: rec };
    });
  },
};
