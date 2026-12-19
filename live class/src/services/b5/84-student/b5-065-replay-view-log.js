// B5-065: which recordings a student has watched or downloaded, and how many replays of missed classes are still unwatched.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'replay-view-log',
  code: 'B5-065',
  group: 'student',
  order: 386,
  who: ['student'],
  name: 'My replay log: watched, downloaded and still unwatched',
  summary:
    'Reads your own recording-view records. Shows each class replay you opened (and whether you downloaded it) and counts missed classes whose complete recording you have never opened.',
  actions: [
    get(
      'My replays',
      '/api/v1/b5/student/replay-log',
      tbl('rows', 'title|Class', 'at|When|time', 'download|Downloaded|bool'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/b5/student/replay-log', { need: 'any', roles: ['student'] }, r => {
      const views = T('rec_views')
        .where(v => v.userId === r.user.id)
        .sort((a, b) => b.ts - a.ts);
      const seen = new Set(views.map(v => v.recordingId));
      const rows = views.map(v => {
        const rec = T('recordings').get(v.recordingId);
        const s = rec && T('sessions').get(rec.sessionId);
        return { title: s ? ctx.kit.cls(s).title : '(removed)', at: v.ts, download: !!v.download };
      });
      let unwatched = 0;
      for (const v of ctx.kit.visibleSessions(r.user)) {
        const a = ctx.kit.attendanceOf(v.id).find(x => x.userId === r.user.id);
        if (!a || ctx.kit.statusOf(a) !== 'absent') continue;
        const rec = T('recordings').find(x => x.sessionId === v.id && x.state === 'complete');
        if (rec && !seen.has(rec.id)) unwatched++;
      }
      return { rows, unwatchedMissedReplays: unwatched };
    });
  },
});
