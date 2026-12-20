export default {
  id: 'attendance-flags',
  order: 59,
  codes: { 'LC-234': ['B', 'Suspicious patterns flagged for human review (never proof of misconduct)'] },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/attendance/flags', { need: 'staff' }, r => {
      const flags = [];
      for (const a of ctx.db.t('attendance').where(a => a.sessionId === r.session.id)) {
        const c = a.computed;
        const u = ctx.db.t('users').get(a.userId)?.name;
        const f = [];
        if (c.multiDevice >= 2) f.push(`Multiple devices detected ${c.multiDevice} times`);
        if (c.disconnects >= 5) f.push(`${c.disconnects} disconnections`);
        if (c.attendedMs && c.attendedMs < 120000) f.push('Very short presence (<2 min)');
        if (c.technicalGapMs > 5 * 60000) f.push('Long technical gaps');
        if (f.length) flags.push({ userId: a.userId, name: u, reasons: f });
      }
      return { flags, disclaimer: 'Flags are prompts for human review and are not evidence of misconduct.' };
    });
  },
};
