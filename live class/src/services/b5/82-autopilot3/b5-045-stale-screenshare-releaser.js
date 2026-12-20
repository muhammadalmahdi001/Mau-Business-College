// B5-045: autonomous: a screen share that outlived its sharer (left the room, class no longer live) is released and announced as stopped.
import { autoUi } from '../../../core/kit.js';
const DEF = {};
export default {
  id: 'stale-screenshare-releaser',
  order: 355,
  group: 'autopilot3',
  codes: { 'B5-045': ['B', 'Stale screen-share releaser: shares with no active sharer are released'] },
  ui: autoUi('stale-screenshare-releaser', {
    title: 'Stale screen-share releaser',
    summary:
      'Every 30 seconds: if the share state names a person who is no longer an active member, or the class is no longer live, the share is cleared, a “stopped” message is pushed to the room, the share ledger row is closed and the release is written to the audit ledger. Nobody else can start sharing while a dead share is held.',
    rows: 'stale',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'sharer', label: 'Sharer' },
      { key: 'sinceMin', label: 'Held (min)' },
    ],
  }),
  init(ctx) {
    const find = () => {
      const out = [];
      for (const st of ctx.db.t('sstate').where(x => x.name === 'screenshare' && x.v?.by)) {
        const s = ctx.db.t('sessions').get(st.sessionId);
        if (!s) continue;
        const on =
          s.status === 'live' &&
          ctx.kit.membersOf(s.id, m => m.userId === st.v.by && m.state === 'active').length > 0;
        if (!on)
          out.push({
            s,
            st,
            title: ctx.kit.cls(s)?.title,
            sharer: ctx.kit.userName(st.v.by),
            sinceMin: Math.round((Date.now() - (st.v.since || Date.now())) / 60000),
          });
      }
      return out;
    };
    ctx.kit.auto('stale-screenshare-releaser', DEF, {
      title: 'Stale screen-share releaser',
      every: [
        30000,
        () => {
          const l = find();
          for (const x of l) {
            const who = x.st.v.by;
            x.st.v.by = null;
            x.st.v.since = null;
            const row = ctx.db
              .t('b5_share_ledger')
              .where(y => y.sessionId === x.s.id && !y.endedAt)
              .sort((a, b) => b.startedAt - a.startedAt)[0];
            if (row) ctx.db.t('b5_share_ledger').update(row.id, { endedAt: Date.now(), stoppedBy: 'system' });
            ctx.rt.publish(x.s.id, 'screenshare.state', { by: null, active: false, stoppedBy: 'system' });
            ctx.kit.audit('b5.screenshare.released', { sharer: who }, { sessionId: x.s.id });
          }
          if (l.length) ctx.save();
          return { released: l.length };
        },
      ],
      extra: r => ({
        stale: find()
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, st, ...x }) => x),
      }),
    });
  },
};
