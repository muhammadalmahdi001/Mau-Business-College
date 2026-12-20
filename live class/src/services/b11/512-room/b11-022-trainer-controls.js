// B11-022: the trainer control panel is assembled on the server from the real state of the class, so a button is only enabled when its action can work (LC-131).
import { multi, sget } from '../../../lib/b11.js';
export function controlsFor({
  status,
  relation,
  waiting = 0,
  recording = false,
  recordingPolicy = 'optional',
  sharing = null,
  micPolicy = 'open',
}) {
  const lead = ['lead', 'admin'].includes(relation);
  const live = status === 'live',
    paused = status === 'paused',
    started = live || paused;
  const C = (id, label, method, path, enabled, reason, extra = {}) => ({
    id,
    label,
    method,
    path,
    enabled: !!enabled,
    reason: enabled ? null : reason,
    ...extra,
  });
  return [
    {
      id: 'lifecycle',
      title: 'Class',
      controls: [
        C(
          'start',
          'Start class',
          'POST',
          'start',
          lead && ['open', 'scheduled'].includes(status),
          !lead ? 'Only the lead trainer can start' : 'The class is ' + status,
        ),
        C(
          'pause',
          'Pause',
          'POST',
          'pause',
          lead && live,
          !lead ? 'Only the lead trainer can pause' : 'The class is not live',
        ),
        C('resume', 'Resume', 'POST', 'resume', lead && paused, 'The class is not paused'),
        C(
          'end',
          'End class',
          'POST',
          'end',
          lead && started,
          !lead ? 'Only the lead trainer can end' : 'The class is not running',
          { confirm: 'End the class for everyone?' },
        ),
      ],
    },
    {
      id: 'people',
      title: 'People',
      controls: [
        C(
          'admit',
          'Admit waiting (' + waiting + ')',
          'GET',
          'waiting',
          started && waiting > 0,
          started ? 'Nobody is waiting' : 'The class is not running',
          { badge: waiting },
        ),
        C(
          'mute_all',
          'Mute everyone',
          'POST',
          'media/mute-all',
          started && micPolicy !== 'hand_only',
          started ? 'Already in hand-raise-only mode' : 'The class is not running',
          { confirm: 'Mute everyone and switch to hand-raise-only?' },
        ),
      ],
    },
    {
      id: 'teaching',
      title: 'Teaching',
      controls: [
        C('poll', 'New poll', 'POST', 'polls', started, 'The class is not running'),
        C('quiz', 'New quiz', 'POST', 'quizzes', started, 'The class is not running'),
        C('announce', 'Announce', 'POST', 'announce', started, 'The class is not running'),
        C('stop_share', 'Stop screen share', 'POST', 'screenshare/stop', !!sharing, 'Nobody is sharing'),
      ],
    },
    {
      id: 'recording',
      title: 'Recording',
      controls: [
        C(
          'rec_start',
          'Start recording',
          'POST',
          'recording/start',
          started && !recording && recordingPolicy !== 'disabled',
          recording
            ? 'Already recording'
            : recordingPolicy === 'disabled'
              ? 'Recording is disabled for this class'
              : 'The class is not running',
        ),
        C(
          'rec_stop',
          'Stop recording',
          'POST',
          'recording/stop',
          recording && recordingPolicy !== 'required',
          recording ? 'This class requires a recording; it stops when the class ends' : 'Not recording',
          { confirm: 'Stop the recording?' },
        ),
      ],
    },
  ];
}
export default multi({
  id: 'trainer-controls',
  code: 'B11-022',
  group: 'room11',
  order: 4122,
  who: ['trainer', 'admin'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: in a live class as lead and as co-trainer, every button must match what the panel says is enabled, and clicking an enabled one must work.',
  closes: {
    'LC-131': [
      'K',
      'Control availability matrix (lifecycle, people, teaching, recording) with the reason a control is off is built and tested on the server; the panel buttons need a browser',
    ],
  },
  name: 'Trainer control panel assembled from the class state',
  summary:
    'Returns the grouped controls for this trainer in this class, each with whether it can work now and, if not, why (class not live, only the lead may end, recording is required by policy). The page draws buttons from this list, so the panel can never offer an action the server would refuse.',
  actions: [
    sget(
      'Controls now',
      '/api/v1/sessions/:sid/b11/controls',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b11/controls', { need: 'staff' }, r => {
      const waiting = ctx.db
        .t('memberships')
        .where(m => m.sessionId === r.session.id && m.state === 'waiting').length;
      const sharing = ctx.sstate(r.session.id, 'screenshare', { by: null, since: null }).by;
      const rec = !!ctx.recordings?.active?.(r.session.id);
      const media = ctx.media.state(r.session.id);
      return {
        result: {
          status: r.session.status,
          groups: controlsFor({
            status: r.session.status,
            relation: r.access.relation,
            waiting,
            recording: rec,
            recordingPolicy: r.cls.policy?.recording || 'optional',
            sharing,
            micPolicy: media.micPolicy,
          }).map(g => ({
            ...g,
            controls: g.controls.map(c => ({ ...c, path: `/api/v1/sessions/${r.session.id}/${c.path}` })),
          })),
        },
      };
    });
  },
});
