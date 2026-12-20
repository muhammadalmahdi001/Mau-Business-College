// B7-072: one ZIP per class holding attendance, chat, polls, quiz results, material hashes and the class’s ledger events, with a manifest of SHA-256 hashes.
import crypto from 'node:crypto';
import { svc, csvRows, get, zipBuild, F } from '../../../lib/b7.js';
export default svc({
  id: 'class-evidence-zip',
  code: 'B7-072',
  group: 'reports7',
  order: 920,
  scope: 'session',
  who: ['teaching'],
  name: 'Class evidence ZIP: attendance, chat, polls, quiz results, material hashes and ledger events with a hash manifest',
  summary:
    'Builds a ZIP in memory: attendance.csv, chat.csv, polls.json, quizzes.csv, materials.csv, ledger.jsonl (this class’s events) and manifest.json listing each file’s size and SHA-256 and the ledger tip hash. Deleted chat text is replaced by “[deleted]”. Downloading is ledgered.',
  actions: [
    get(
      'Download evidence ZIP',
      '/api/v1/sessions/:sid/b7/evidence.zip',
      { type: 'download', file: 'evidence.zip' },
      { who: ['teaching'] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/evidence.zip', { need: 'teaching' }, r => {
      const s = r.session,
        T = n => ctx.db.t(n);
      const name = u => ctx.kit.userName(u);
      const files = [];
      files.push({
        name: 'attendance.csv',
        data: csvRows([
          ['student', 'status', 'first_admitted', 'minutes_present', 'minutes_late'],
          ...T('attendance')
            .where(a => a.sessionId === s.id)
            .map(a => [
              name(a.userId),
              ctx.kit.statusOf(a),
              a.computed?.firstAdmittedAt ? new Date(a.computed.firstAdmittedAt).toISOString() : '',
              Math.round((a.computed?.attendedMs || 0) / 60000),
              ctx.kit.lateMin(s, a) ?? '',
            ]),
        ]),
      });
      files.push({
        name: 'chat.csv',
        data: csvRows([
          ['time', 'name', 'role', 'text'],
          ...T('chat')
            .where(c => c.sessionId === s.id && c.kind === 'msg')
            .sort((a, b) => a.ts - b.ts)
            .map(c => [
              new Date(c.ts).toISOString(),
              name(c.userId),
              c.role,
              c.deleted ? '[deleted]' : c.text,
            ]),
        ]),
      });
      files.push({
        name: 'polls.json',
        data: JSON.stringify(
          T('polls')
            .where(p => p.sessionId === s.id)
            .map(p => ({
              title: p.title,
              options: p.options,
              correct: p.correct,
              status: p.status,
              responses: T('poll_responses').count(x => x.pollId === p.id),
            })),
          null,
          1,
        ),
      });
      files.push({
        name: 'quizzes.csv',
        data: csvRows([
          ['quiz', 'student', 'score', 'max', 'submitted'],
          ...T('quiz_attempts')
            .where(a => a.sessionId === s.id && a.submittedAt)
            .map(a => [
              T('quizzes').get(a.quizId)?.title,
              name(a.userId),
              a.score,
              a.max,
              new Date(a.submittedAt).toISOString(),
            ]),
        ]),
      });
      files.push({
        name: 'materials.csv',
        data: csvRows([
          ['title', 'version', 'sha256'],
          ...T('materials')
            .where(m => m.sessionId === s.id)
            .map(m => [m.title, m.currentVersion, (m.versions || []).slice(-1)[0]?.sha256 || '']),
        ]),
      });
      const led = ctx.b7?.ledgerBySession
        ? ctx.b7.ledgerBySession(s.id, 100000)
        : ctx.audit.read().filter(e => e.sessionId === s.id);
      files.push({ name: 'ledger.jsonl', data: led.map(e => JSON.stringify(e)).join('\n') + '\n' });
      const manifest = {
        sessionId: s.id,
        class: r.cls.title,
        generatedAt: new Date().toISOString(),
        ledgerTip: led.length ? led[led.length - 1].hash : null,
        files: files.map(f => ({
          name: f.name,
          bytes: Buffer.byteLength(f.data),
          sha256: crypto.createHash('sha256').update(f.data).digest('hex'),
        })),
      };
      files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 1) });
      ctx.log.audit(r, 'b7.evidence.downloaded', { files: files.length }, s.id);
      return {
        __raw: {
          status: 200,
          body: zipBuild(files),
          headers: {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="evidence-${s.id}.zip"`,
          },
        },
      };
    });
  },
});
