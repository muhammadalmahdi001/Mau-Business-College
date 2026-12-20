// B4-086: critical alerts nobody acknowledged are re-sent to admins at 10 and 30 minutes, then marked urgent.
import { autoUi } from '../../../core/kit.js';
const DEF = { level1Min: 10, level2Min: 30 };
export default {
  id: 'alert-escalation-ladder',
  order: 331,
  group: 'comms2',
  codes: {
    'B4-086': [
      'B',
      'Alert escalation ladder: unacknowledged critical alerts re-sent to admins at two time limits',
    ],
  },
  ui: autoUi('alert-escalation-ladder', {
    title: 'Alert escalation ladder',
    summary:
      'Critical alerts from the alert centre that have not been acknowledged are re-notified to all admins after level 1 minutes, and again as URGENT after level 2 minutes. Each level is sent once per alert (dedupe key). Acknowledging an alert stops the ladder.',
    def: DEF,
    labels: { level1Min: 'Level 1 after (min)', level2Min: 'Level 2 after (min)' },
    rows: 'open',
    cols: [
      { key: 'kind', label: 'Alert' },
      { key: 'ageMin', label: 'Age (min)' },
      { key: 'level', label: 'Level reached' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const open = () => ctx.db.t('b3_alerts').where(a => a.severity === 'critical' && !a.ackAt);
    const lvl = (a, c) => {
      const m = (Date.now() - a.createdAt) / 60000;
      return m >= c.level2Min ? 2 : m >= c.level1Min ? 1 : 0;
    };
    ctx.kit.auto('alert-escalation-ladder', DEF, {
      ranges: { level1Min: '1..1440', level2Min: '2..2880' },
      title: 'Alert escalation ladder',
      every: [
        60000,
        c => {
          let sent = 0;
          for (const a of open()) {
            const l = lvl(a, c);
            for (let k = 1; k <= l; k++)
              sent += ctx.notify(ctx.kit.adminIds(), {
                type: 'b4.escalation',
                title: (k === 2 ? 'URGENT: ' : 'Unacknowledged: ') + String(a.kind).replace(/[._-]/g, ' '),
                body: a.text,
                sessionId: a.sessionId || undefined,
                dedupeKey: `b4esc:${a.id}:${k}`,
              }).length;
          }
          return { sent };
        },
      ],
      extra: (r, c) => ({
        open:
          r.user.role === 'admin'
            ? open().map(a => ({
                kind: a.kind,
                ageMin: Math.round((Date.now() - a.createdAt) / 60000),
                level: lvl(a, c),
              }))
            : [],
      }),
    });
  },
};
