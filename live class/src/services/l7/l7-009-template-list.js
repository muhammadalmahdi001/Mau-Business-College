// L7-009: list the notification wording that is live now. Proposing a change needed the exact internal name of the
// notification type, and nothing showed what the current wording or its allowed placeholders were. This lists all of
// them, so an administrator can start from the real text.
export default {
  id: 'l7-template-list',
  order: 7309,
  group: 'l7',
  codes: {
    'L7-009': [
      'B',
      'List live notification templates with their current wording and the placeholders each allows',
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/comms/templates', { need: 'admin' }, () => {
      const row = ctx.db.t('kv').get('templates');
      const v = row?.v || {};
      const vars = s => [...new Set([...String(s).matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)].map(m => m[1]))];
      return {
        rows: Object.entries(v)
          .map(([type, t]) => ({
            type,
            version: t.v || 1,
            title: t.title,
            body: t.body,
            placeholders: [...new Set([...vars(t.title), ...vars(t.body)])],
          }))
          .sort((a, b) => a.type.localeCompare(b.type)),
      };
    });
  },
};
