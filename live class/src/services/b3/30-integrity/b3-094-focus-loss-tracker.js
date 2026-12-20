// B3-094: records when a student's class tab loses and regains focus (reported by the browser Page Visibility API) and totals the hidden time per student; the class page reports automatically through a small live module.
export default {
  id: 'focus-loss-tracker',
  order: 160.3,
  group: 'integrity',
  codes: {
    'B3-094': [
      'P',
      'Focus-loss tracker: hidden-tab time per student from Page Visibility events',
      'client-reported: a modified client can lie, a phone call also hides the tab, and it cannot see other windows',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin', 'student'],
    title: 'Focus tracking',
    summary:
      'Your browser tells the class when this tab is hidden and shown again. Staff see total hidden seconds and number of switches. It is a prompt for a conversation, not evidence of cheating: notifications, calls and split screens all hide the tab. Students see only their own figures.',
    live: 'live/b3-094-focus.js',
    actions: [
      {
        id: 'run',
        label: 'Hidden-tab time',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/focus',
        fields: [],
        auto: true,
        who: ['trainer', 'admin', 'student'],
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'switches', label: 'Switches' },
            { key: 'hiddenSec', label: 'Hidden s' },
            { key: 'longestSec', label: 'Longest s' },
            { key: 'pctOfClass', label: '% of class' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_focus');
    ctx.route('POST', '/api/v1/sessions/:sid/b3/focus', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { state: 'enum:hidden|visible' });
      if (r.session.status !== 'live' || r.user.role !== 'student') return { ignored: true };
      T().insert({ sessionId: r.session.id, userId: r.user.id, state: b.state, ts: Date.now() });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b3/focus', { need: 'access' }, r => {
      const staff = ctx.kit.isStaffRel(r.access.relation) || r.access.relation === 'assessor';
      const end = r.session.actualEnd || Date.now(),
        start = r.session.actualStart || r.session.plannedStart;
      const dur = Math.max(1, (end - start) / 1000);
      const by = new Map();
      for (const e of T()
        .where(x => x.sessionId === r.session.id && (staff || x.userId === r.user.id))
        .sort((a, c) => a.ts - c.ts)) {
        const u = by.get(e.userId) || {
          userId: e.userId,
          switches: 0,
          hiddenSec: 0,
          longestSec: 0,
          since: null,
        };
        if (e.state === 'hidden' && u.since === null) {
          u.since = e.ts;
          u.switches++;
        } else if (e.state === 'visible' && u.since !== null) {
          const d = (e.ts - u.since) / 1000;
          u.hiddenSec += d;
          u.longestSec = Math.max(u.longestSec, d);
          u.since = null;
        }
        by.set(e.userId, u);
      }
      const students = [...by.values()]
        .map(u => {
          if (u.since !== null) {
            const d = (end - u.since) / 1000;
            u.hiddenSec += d;
            u.longestSec = Math.max(u.longestSec, d);
          }
          return {
            userId: u.userId,
            name: ctx.kit.userName(u.userId),
            switches: u.switches,
            hiddenSec: Math.round(u.hiddenSec),
            longestSec: Math.round(u.longestSec),
            pctOfClass: ctx.kit.stats.round((100 * u.hiddenSec) / dur, 1),
          };
        })
        .sort((a, c) => c.hiddenSec - a.hiddenSec);
      if (staff)
        ctx.kit.audit(
          'focus.viewed',
          { n: students.length },
          { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
        );
      return { students };
    });
  },
};
