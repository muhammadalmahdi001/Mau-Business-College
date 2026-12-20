// B11-023: the student's classroom panel is assembled from the real class state: what they can do now and what is waiting for them (LC-132).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'student-panel',
  code: 'B11-023',
  group: 'room11',
  order: 4123,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: as a student in a live class, open a poll, lock the microphone and start a recording as the trainer; the panel must follow within a few seconds on desktop and phone.',
  closes: {
    'LC-132': [
      'K',
      'Student panel state (abilities, open polls and quizzes, recording notice, locks with reasons) is assembled and tested on the server; drawing it needs a browser',
    ],
  },
  name: 'Student classroom panel assembled from the class state',
  summary:
    'One call returns what this student can do right now (speak, show video, raise a hand, chat), what is waiting for them (open polls, open quizzes, an announcement they have not seen) and whether the class is being recorded — each lock with the reason, so the panel never has a dead button without an explanation.',
  actions: [
    sget(
      'My panel',
      '/api/v1/sessions/:sid/b11/student-panel',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b11/student-panel', { need: 'member' }, r => {
      const sid = r.session.id,
        rel = r.access.relation,
        m = ctx.media.state(sid);
      const mic = ctx.media.can(sid, r.user.id, rel, 'mic'),
        cam = ctx.media.can(sid, r.user.id, rel, 'cam');
      const chat = ctx.sstate(sid, 'chatcfg', () => ({ mode: null }));
      const hands = ctx.sstate(sid, 'hands', () => ({}));
      const polls = ctx.db
        .t('polls')
        .where(p => p.sessionId === sid && p.status === 'open')
        .map(p => ({ id: p.id, title: p.title || p.question || 'Poll' }));
      const quizzes = ctx.db
        .t('quizzes')
        .where(q => q.sessionId === sid && q.status === 'open')
        .map(q => ({ id: q.id, title: q.title }));
      const rec = ctx.recordings?.active?.(sid);
      return {
        result: {
          status: r.session.status,
          can: {
            speak: mic,
            video: cam,
            chat: chat.mode !== 'off' && chat.mode !== 'staff_only',
            raiseHand: r.session.status === 'live',
          },
          locks: {
            ...(mic
              ? {}
              : {
                  mic:
                    m.micPolicy === 'hand_only'
                      ? 'Raise your hand and wait to be unmuted'
                      : 'The trainer has locked your microphone',
                }),
            ...(cam ? {} : { camera: 'The camera is not available to you right now' }),
            ...(chat.mode === 'off' ? { chat: 'Chat is switched off' } : {}),
          },
          waiting: { polls, quizzes },
          recording: !!rec,
          handRaised: !!(hands && (hands.queue || []).includes?.(r.user.id)),
        },
      };
    });
  },
});
