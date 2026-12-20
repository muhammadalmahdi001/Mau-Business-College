// B11-026: explicit permission through the browser's own screen-share prompt: the server keeps the outcome and never leaves a share "active" after a refusal (LC-150).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'share-consent',
  code: 'B11-026',
  group: 'room11',
  order: 4126,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-share.js',
  limit:
    'TEST IN BROWSER: start a share and press “Cancel” in the browser’s prompt; the “sharing” banner must disappear for everyone at once. Repeat with permission denied by the operating system (macOS screen recording).',
  closes: {
    'LC-150': [
      'K',
      'Outcome ledger and automatic release of the share slot after a cancelled or denied prompt are built and tested; the prompt itself is the browser’s',
    ],
  },
  name: 'Screen-share prompt outcome: granted, cancelled or denied, never a ghost share',
  summary:
    'The server reserves the one share slot first, the browser then asks the person. If the person cancels or the system refuses, the page reports it and the server releases the slot and clears the banner for everyone. Every outcome is written to the class log.',
  actions: [
    sget(
      'Share outcomes in this class',
      '/api/v1/sessions/:sid/b11/share/outcomes',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'outcome', label: 'Outcome' },
          { key: 'at', label: 'When', fmt: 'time' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/b11/share/outcome', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        outcome: 'enum:granted|cancelled|denied|no_support|error',
        error: 'str:0..80?',
      });
      ctx.db.t('b11_share_outcomes').insert({
        sid: r.session.id,
        userId: r.user.id,
        outcome: b.outcome,
        error: b.error || null,
        ts: Date.now(),
      });
      let released = false;
      if (b.outcome !== 'granted') {
        const s = ctx.sstate(r.session.id, 'screenshare', { by: null, since: null });
        if (s.by === r.user.id) {
          s.by = null;
          s.since = null;
          ctx.save();
          ctx.rt.publish(r.session.id, 'screenshare.state', {
            by: null,
            active: false,
            stoppedBy: r.user.id,
            reason: b.outcome,
          });
          released = true;
        }
      }
      ctx.log.audit(r, 'screenshare.outcome', { outcome: b.outcome });
      return { result: { released } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/share/outcomes', { need: 'staff' }, r => ({
      result: {
        rows: ctx.db
          .t('b11_share_outcomes')
          .where(x => x.sid === r.session.id)
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 100)
          .map(x => ({ userId: x.userId, name: ctx.kit.userName(x.userId), outcome: x.outcome, at: x.ts })),
      },
    }));
  },
});
