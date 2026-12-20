// B7-077: a person’s own data held by the live-class system, gathered into one ZIP: profile, seats, attendance, their chat, quiz attempts, feedback, consents, notifications and ledger events.
import crypto from 'node:crypto';
import { svc, csvRows, get, zipBuild, F } from '../../../lib/b7.js';
export default svc({
  id: 'subject-data-pack',
  code: 'B7-077',
  group: 'reports7',
  order: 925,
  who: ['student', 'trainer', 'admin'],
  name: 'Subject data pack: everything held about one person gathered into a ZIP (right of access)',
  summary:
    'A person downloads their own pack; an administrator can build one for another person (ledgered, named in the ledger). Contains profile.json, memberships.csv, attendance.csv, chat.csv (only their messages), quiz_attempts.json, feedback.json, consents.csv, notifications.csv, ledger.jsonl (events where they acted) and manifest.json with file hashes. Other people’s messages and names are not included.',
  actions: [
    get(
      'Download my data',
      '/api/v1/b7/me/data-pack',
      { type: 'download', file: 'my-data.zip' },
      { fields: [{ name: 'studentId', label: 'Person (admin only)', ref: 'students', optional: true }] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/me/data-pack', { need: 'any' }, r => {
      let uid = r.user.id;
      if (r.query.studentId && r.query.studentId !== r.user.id) {
        ctx.kit.need(r.user.role === 'admin', 403, 'admin_only');
        uid = r.query.studentId;
      }
      const u = ctx.db.t('users').get(uid);
      if (!u) throw new ctx.HttpError(404, 'user_not_found');
      const T = n => ctx.db.t(n);
      const iso = t => (t ? new Date(t).toISOString() : '');
      const files = [
        {
          name: 'profile.json',
          data: JSON.stringify(
            {
              id: u.id,
              name: u.name,
              externalId: u.externalId,
              role: u.role,
              active: u.active,
              createdAt: iso(u.createdAt),
            },
            null,
            1,
          ),
        },
        {
          name: 'memberships.csv',
          data: csvRows([
            ['session', 'role', 'state', 'admitted', 'joined'],
            ...T('memberships')
              .where(m => m.userId === uid)
              .map(m => [
                ctx.kit.cls(T('sessions').get(m.sessionId) || {})?.title,
                m.role,
                m.state,
                iso(m.admittedAt),
                iso(m.joinedAt),
              ]),
          ]),
        },
        {
          name: 'attendance.csv',
          data: csvRows([
            ['session', 'status', 'minutes_present'],
            ...T('attendance')
              .where(a => a.userId === uid)
              .map(a => [
                ctx.kit.cls(T('sessions').get(a.sessionId) || {})?.title,
                ctx.kit.statusOf(a),
                Math.round((a.computed?.attendedMs || 0) / 60000),
              ]),
          ]),
        },
        {
          name: 'chat.csv',
          data: csvRows([
            ['time', 'session', 'text'],
            ...T('chat')
              .where(c => c.userId === uid && c.kind === 'msg')
              .map(c => [
                iso(c.ts),
                ctx.kit.cls(T('sessions').get(c.sessionId) || {})?.title,
                c.deleted ? '[deleted]' : c.text,
              ]),
          ]),
        },
        {
          name: 'quiz_attempts.json',
          data: JSON.stringify(
            T('quiz_attempts').where(a => a.userId === uid),
            null,
            1,
          ),
        },
        {
          name: 'feedback.json',
          data: JSON.stringify(
            T('feedback').where(f => f.userId === uid),
            null,
            1,
          ),
        },
        {
          name: 'consents.csv',
          data: csvRows([
            ['time', 'kind', 'notice_version'],
            ...T('consents')
              .where(c => c.userId === uid)
              .map(c => [iso(c.ts), c.kind, c.noticeVersion]),
          ]),
        },
        {
          name: 'notifications.csv',
          data: csvRows([
            ['time', 'type', 'title', 'read'],
            ...T('notifications')
              .where(n => n.userId === uid)
              .map(n => [iso(n.createdAt), n.type, n.title, !!n.read]),
          ]),
        },
        {
          name: 'ledger.jsonl',
          data:
            ctx.audit
              .read()
              .filter(e => e.actorId === uid)
              .map(e =>
                JSON.stringify({ ts: e.ts, type: e.type, sessionId: e.sessionId, payload: e.payload }),
              )
              .join('\n') + '\n',
        },
      ];
      files.push({
        name: 'manifest.json',
        data: JSON.stringify(
          {
            subject: u.id,
            generatedAt: new Date().toISOString(),
            files: files.map(f => ({
              name: f.name,
              bytes: Buffer.byteLength(f.data),
              sha256: crypto.createHash('sha256').update(f.data).digest('hex'),
            })),
          },
          null,
          1,
        ),
      });
      ctx.log.audit(r, 'b7.datapack.built', { self: uid === r.user.id }, uid);
      return {
        __raw: {
          status: 200,
          body: zipBuild(files),
          headers: {
            'content-type': 'application/zip',
            'content-disposition': 'attachment; filename="my-data.zip"',
          },
        },
      };
    });
  },
});
