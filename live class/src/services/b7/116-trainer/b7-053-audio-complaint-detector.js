// B7-053: several students writing “cannot hear” (English or Swahili) within two minutes alerts the lead to check the microphone.
import { autoSvc, b7t } from '../../../lib/b7.js';
export const RE =
  /(can'?t|cannot|can not|couldn'?t)\s+hear|no sound|not audible|inaudible|you'?re muted|you are muted|too (quiet|low)|sound (is )?(bad|low|breaking)|echo|hatusikii|sikusikii|sisikii|haisikiki|sauti haiko|sauti ni ndogo/i;
export default autoSvc({
  id: 'audio-complaint-detector',
  code: 'B7-053',
  group: 'trainer7',
  order: 874,
  name: 'Audio-complaint detector: “cannot hear” in chat (English or Swahili) from several students alerts the lead',
  who: ['trainer', 'admin'],
  summary:
    'Every 20 seconds each live class’s student chat of the last two minutes is matched against phrases such as “can’t hear”, “no sound”, “you are muted”, “echo”, “hatusikii”, “sauti haiko”. When at least the set number of different students match (2 in classes under 8 students), the lead gets one alert per 10 minutes naming the count. Message text is never copied into the alert.',
  def: { windowSec: 120, minStudents: 3 },
  labels: { windowSec: 'Window (seconds)', minStudents: 'Different students needed' },
  ranges: { windowSec: '30..600', minStudents: '2..20' },
  everyMs: 20000,
  rows: 'events',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'sessionId', label: 'Class session' },
    { key: 'students', label: 'Students' },
  ],
  run(ctx, cfg) {
    const E = b7t(ctx)('audio_complaints');
    let n = 0;
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      const roster = ctx.kit.membersOf(s.id, m => m.role === 'student').length;
      const need = roster < 8 ? Math.min(2, cfg.minStudents) : cfg.minStudents;
      const who = new Set(
        ctx.db
          .t('chat')
          .where(
            c =>
              c.sessionId === s.id &&
              c.kind === 'msg' &&
              c.role === 'student' &&
              !c.deleted &&
              Date.now() - c.ts <= cfg.windowSec * 1000 &&
              RE.test(c.text || ''),
          )
          .map(c => c.userId),
      );
      if (who.size >= need) {
        const a = ctx.kit.alert({
          kind: 'audio.complaints',
          severity: 'warning',
          sessionId: s.id,
          key: 'b7audio:' + s.id,
          ttlMs: 600000,
          text: `${who.size} students say they cannot hear. Check your microphone and unmute status.`,
        });
        if (!a.duplicate) {
          E.insert({ at: Date.now(), sessionId: s.id, students: who.size });
          n++;
        }
      }
    }
    return { alerts: n };
  },
  extra: ctx => ({
    events: b7t(ctx)('audio_complaints')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
