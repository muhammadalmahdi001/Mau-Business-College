// B6-100: autonomous: five minutes after a class ends, a digest of its attendance, recording hashes, poll results and chat count is written to the ledger as one “sealed” event.
import { autoSvc, sha } from '../../../lib/b6.js';
export const digest = (ctx, sid) => {
  const T = n => ctx.db.t(n);
  const att = T('attendance')
    .where(a => a.sessionId === sid)
    .map(a => [
      a.userId,
      a.technicalStatus,
      a.officialStatus,
      a.state,
      Math.round(a.computed?.presentMs || a.computed?.attendedMs || 0),
    ])
    .sort();
  const rec = T('recordings')
    .where(r => r.sessionId === sid)
    .map(r => [r.id, r.sha256 || ''])
    .sort();
  const polls = T('polls')
    .where(p => p.sessionId === sid)
    .map(p => [p.id, T('poll_responses').count(x => x.pollId === p.id)])
    .sort();
  const chat = T('chat').count(c => c.sessionId === sid);
  return {
    attendanceRows: att.length,
    recordings: rec.length,
    polls: polls.length,
    chatMessages: chat,
    digest: sha(JSON.stringify({ att, rec, polls, chat })),
  };
};
export default autoSvc({
  id: 'session-evidence-seal',
  code: 'B6-100',
  group: 'ledger6',
  order: 609,
  name: 'Session evidence seal: one ledger digest of attendance, recordings, polls and chat after each class',
  closes: {
    'LC-310': [
      'P',
      'End-of-class digest in the ledger makes later changes to those records detectable by B6-101',
    ],
  },
  st: 'P',
  limit:
    'Changes made after the seal are detected by comparison (B6-101), not blocked; official attendance corrections are expected and appear as a changed digest with their own ledger events.',
  summary:
    'Waits 5 minutes after the class ends so late recording and attendance processing finish, then appends “b6.session.sealed” with counts and a SHA-256 digest. Each class is sealed once.',
  def: { delayMin: 5 },
  labels: { delayMin: 'Seal after (minutes)' },
  ranges: { delayMin: '1..120' },
  everyMs: 60000,
  rows: 'rows',
  cols: [
    { key: 'sessionId', label: 'Class' },
    { key: 'at', label: 'Sealed', fmt: 'time' },
    { key: 'attendanceRows', label: 'Attendance rows' },
    { key: 'recordings', label: 'Recordings' },
  ],
  run(ctx, c) {
    const sealed = new Set(
      ctx.audit
        .read()
        .filter(e => e.type === 'b6.session.sealed')
        .map(e => e.sessionId),
    );
    let n = 0;
    for (const s of ctx.db
      .t('sessions')
      .where(
        x =>
          x.status === 'ended' &&
          x.actualEnd &&
          Date.now() - x.actualEnd > c.delayMin * 60000 &&
          !sealed.has(x.id),
      )) {
      ctx.audit.append({
        type: 'b6.session.sealed',
        sessionId: s.id,
        actorId: 'system',
        actorRole: 'system',
        payload: digest(ctx, s.id),
      });
      n++;
    }
    return { sealed: n };
  },
  extra: ctx => ({
    rows: ctx.audit
      .read()
      .filter(e => e.type === 'b6.session.sealed')
      .slice(-30)
      .map(e => ({ sessionId: e.sessionId, at: e.ts, ...e.payload })),
  }),
});
