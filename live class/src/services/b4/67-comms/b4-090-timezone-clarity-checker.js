// B4-090: flags announcements that state a clock time without saying which time zone.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'timezone-clarity-checker',
  code: 'B4-090',
  group: 'comms2',
  order: 335,
  scope: 'session',
  who: ['staff'],
  name: 'Time-zone clarity checker: clock times in announcements with no zone',
  summary:
    'Finds clock times (14:30, 2pm, 2:30 pm) in announcements and checks the same message for a zone word (EAT, Nairobi, UTC, GMT, local time). Messages with a time but no zone are listed with the exact times found, because learners abroad or on shifts misread them.',
  actions: [
    get(
      'Check announcements',
      '/api/v1/sessions/:sid/b4/timezone-clarity',
      tbl('items', 'text|Announcement', 'times|Times found', 'zone|Zone stated|bool'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = /\b(\d{1,2}[:.]\d{2}\s?(?:am|pm)?|\d{1,2}\s?(?:am|pm))\b/gi,
      Z = /\b(EAT|UTC|GMT|Nairobi|East Africa|local time)\b/i;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/timezone-clarity', { need: 'staff' }, r => ({
      items: ctx.db
        .t('chat')
        .where(c => c.sessionId === r.session.id && c.kind === 'announce' && !c.deleted)
        .map(c => ({
          text: String(c.text).slice(0, 110),
          times: [...String(c.text).matchAll(T)].map(m => m[1]).join(', '),
          zone: Z.test(c.text),
        }))
        .filter(x => x.times),
    }));
  },
});
