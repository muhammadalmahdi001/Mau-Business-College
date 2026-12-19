// B5-116: counts how many feedback comments mention each theme (audio, video, pace, examples, network, materials, repetition) using an English and Kiswahili word list.
import { svc, get, tbl } from '../../../lib/b5.js';
const THEMES = {
  audio: ['audio', 'sound', 'mic', 'microphone', 'sauti', 'echo'],
  video: ['video', 'camera', 'screen', 'picha'],
  'pace: too fast': ['too fast', 'fast', 'haraka', 'rushed'],
  'pace: too slow': ['too slow', 'slow', 'polepole', 'boring'],
  examples: ['example', 'examples', 'mfano', 'mifano', 'practical'],
  network: ['network', 'internet', 'lag', 'connection', 'mtandao', 'disconnect', 'data'],
  materials: ['notes', 'slides', 'material', 'materials', 'handout', 'vifaa'],
  repetition: ['repeat', 'again', 'rudia', 'clarify', 'explain'],
};
export default svc({
  id: 'feedback-theme-counter',
  code: 'B5-116',
  group: 'reports3',
  order: 522,
  who: ['trainer', 'admin'],
  name: 'Feedback themes: audio, pace, examples, network… counted per class',
  summary:
    'Reads the free-text comments on feedback for the classes you lead (admins: all) and counts comments that contain a theme word (whole-word match, English and Kiswahili). Shows per theme how many comments, the share of all comments, and one example comment each. No sentiment guessing — only counted words.',
  actions: [
    get(
      'Themes',
      '/api/v1/b5/reports/feedback-themes',
      tbl('rows', 'theme|Theme', 'count|Comments', 'sharePct|Share %', 'example|Example'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/reports/feedback-themes',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const mine = new Set(
          ctx.db
            .t('classes')
            .where(k => r.user.role === 'admin' || k.leadId === r.user.id)
            .map(k => k.id),
        );
        const cm = [];
        for (const f of ctx.db.t('feedback').where(f => f.comment)) {
          const s = ctx.db.t('sessions').get(f.sessionId);
          if (s && mine.has(s.classId)) cm.push(String(f.comment).toLowerCase());
        }
        const has = (c, w) =>
          new RegExp('(^|[^\\p{L}])' + w.replace(/ /g, '\\s+') + '([^\\p{L}]|$)', 'u').test(c);
        const rows = Object.entries(THEMES)
          .map(([theme, ws]) => {
            const hit = cm.filter(c => ws.some(w => has(c, w)));
            return {
              theme,
              count: hit.length,
              sharePct: cm.length ? Math.round((1000 * hit.length) / cm.length) / 10 : null,
              example: hit[0] ? hit[0].slice(0, 80) : '—',
            };
          })
          .sort((a, b) => b.count - a.count);
        return { comments: cm.length, rows };
      },
    );
  },
});
