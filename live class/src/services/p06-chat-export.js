export default {
  id: 'chat-export',
  order: 56.5,
  codes: {
    'LC-340': ['B', 'Chat export only for a stated purpose, staff only, audited, private messages excluded'],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/chat-export', { need: 'staff' }, r => {
      const b = ctx.validate(r.query, { purpose: 'str:10..200' });
      const rows = ['time,sender,role,kind,text'];
      for (const m of ctx.db
        .t('chat')
        .where(m => m.sessionId === r.session.id && !m.deleted && m.kind !== 'private')
        .sort((a, b) => a.ts - b.ts))
        rows.push(
          [new Date(m.ts).toISOString(), m.name, m.role, m.kind, m.text]
            .map(v => '"' + String(v).replace(/"/g, '""') + '"')
            .join(','),
        );
      ctx.log.audit(r, 'chat.exported', { purpose: b.purpose, rows: rows.length - 1 });
      return {
        __raw: {
          body: rows.join('\n'),
          headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="chat.csv"' },
        },
      };
    });
  },
};
