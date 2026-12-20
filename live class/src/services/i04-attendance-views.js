export default {
  id: 'attendance-views',
  order: 57,
  codes: {
    'LC-224': ['B', 'Student attendance history (own records only)'],
    'LC-476': ['B', 'Authorised attendance history on student dashboard'],
    'LC-475': ['B', 'Current attendance status shown live'],
    'LC-225': ['B', 'Trainer attendance dashboard'],
    'LC-453': ['B', 'Classes requiring attendance review listed'],
    'LC-462': ['B', 'Trainer reviews authorised attendance history'],
    'LC-432': ['B', 'Attendance summary'],
    'LC-433': ['B', 'Participant activity timeline'],
    'LC-222': ['B', 'Downloadable attendance report for authorised staff'],
    'LC-223': ['P', 'Attendance export in CSV', 'PDF export not built'],
    'LC-488': ['B', "Students never see another student's attendance"],
  },
  init(ctx) {
    const row = a => ({
      userId: a.userId,
      name: ctx.db.t('users').get(a.userId)?.name,
      technicalStatus: a.technicalStatus,
      officialStatus: a.officialStatus,
      state: a.state,
      attendedMin: Math.round(a.computed.attendedMs / 60000),
      gapMin: Math.round(a.computed.technicalGapMs / 60000),
      firstAdmittedAt: a.computed.firstAdmittedAt,
      lastDepartedAt: a.computed.lastDepartedAt,
    });
    ctx.route('GET', '/api/v1/attendance/me', { need: 'any', roles: ['student'] }, r => ({
      history: ctx.db
        .t('attendance')
        .where(a => a.userId === r.user.id)
        .map(a => {
          const s = ctx.db.t('sessions').get(a.sessionId);
          const c = ctx.db.t('classes').get(s.classId);
          return {
            sessionId: a.sessionId,
            title: c.title,
            date: s.plannedStart,
            status: a.officialStatus || (a.state === 'final' ? a.technicalStatus : 'pending_review'),
            attendedMin: Math.round(a.computed.attendedMs / 60000),
          };
        }),
    }));
    ctx.route('GET', '/api/v1/sessions/:sid/attendance/live', { need: 'member' }, r => {
      const c = ctx.attendance.compute(r.session.id, r.user.id);
      return {
        status: ctx.attendanceStatus.derive(r.session, r.cls, c),
        attendedMin: Math.round(c.attendedMs / 60000),
        note: 'Technical presence only until approved by staff',
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/attendance', { need: 'staff' }, r => {
      const rows = ctx.db.t('attendance').where(a => a.sessionId === r.session.id);
      const by = {};
      for (const a of rows) {
        const k = a.officialStatus || a.technicalStatus;
        by[k] = (by[k] || 0) + 1;
      }
      return {
        finalised: rows.length > 0,
        rows: rows.map(row),
        summary: by,
        generatedAt: Date.now(),
        tz: r.cls.tz,
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/attendance.csv', { need: 'staff' }, r => {
      const lines = [
        'student,technical_status,official_status,attended_min,technical_gap_min,first_admitted,last_departed',
      ];
      for (const a of ctx.db.t('attendance').where(a => a.sessionId === r.session.id)) {
        const x = row(a);
        lines.push(
          [
            x.name,
            x.technicalStatus,
            x.officialStatus || '',
            x.attendedMin,
            x.gapMin,
            x.firstAdmittedAt ? new Date(x.firstAdmittedAt).toISOString() : '',
            x.lastDepartedAt ? new Date(x.lastDepartedAt).toISOString() : '',
          ]
            .map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"')
            .join(','),
        );
      }
      ctx.log.audit(r, 'report.exported', { report: 'attendance' });
      return {
        __raw: {
          body: lines.join('\n'),
          headers: {
            'content-type': 'text/csv',
            'content-disposition': `attachment; filename="attendance-${r.session.id}.csv"`,
          },
        },
      };
    });
    ctx.route(
      'GET',
      '/api/v1/dashboard/attendance-review',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const mine = ctx.views.forUser(r.user).filter(s => s.status === 'ended');
        return {
          sessions: mine
            .map(s => ({
              ...s,
              pending: ctx.db
                .t('attendance')
                .count(a => a.sessionId === s.id && a.state === 'pending_review'),
            }))
            .filter(s => s.pending > 0),
        };
      },
    );
  },
};
