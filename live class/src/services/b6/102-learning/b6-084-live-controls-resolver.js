// B6-084: works out which controls a person should be offered right now from the class state, their room role, the media policy, the recording state and open polls, so the interface does not show buttons that will be refused.
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'live-controls-resolver',
  code: 'B6-084',
  group: 'learn6',
  order: 743,
  scope: 'session',
  who: ['member'],
  name: 'Live controls resolver: the controls this person may use right now',
  closes: {
    'LC-458': ['B', 'Control availability computed from class state, role, policy and recording state'],
  },
  summary:
    'Returns a list of control ids with allowed true/false and the reason when false (for example “class not live”, “microphone not granted”, “recording already running”). Staff get start/pause/end and recording controls; everyone gets hand, chat, polls and leave according to their right.',
  actions: [get('My controls', '/api/v1/sessions/:sid/b6/controls', kv(), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b6/controls', { need: 'member' }, r => {
      const s = r.session,
        staff = ctx.rbac.isStaff(r),
        rel = r.access.relation;
      const live = s.status === 'live',
        paused = s.status === 'paused';
      const rec = ctx.db
        .t('recordings')
        .find(x => x.sessionId === s.id && ['recording', 'paused'].includes(x.state));
      const caps = k => (ctx.roleCaps ? ctx.roleCaps.allowed(r.member.role, k) : true);
      const C = [];
      const add = (id, ok, why) => C.push({ id, allowed: !!ok, reason: ok ? null : why });
      add(
        'mic',
        ctx.media.can(s.id, r.user.id, rel, 'mic') && (live || paused),
        live || paused ? 'microphone not granted by policy' : 'class not live',
      );
      add(
        'camera',
        ctx.media.can(s.id, r.user.id, rel, 'cam') && live,
        live ? 'camera not granted by policy' : 'class not live',
      );
      add(
        'screen',
        ctx.media.can(s.id, r.user.id, rel, 'screen') && live,
        live ? 'screen sharing not granted' : 'class not live',
      );
      add(
        'chat',
        caps('chat') && (live || paused),
        live || paused ? 'chat disabled for your role' : 'class not live',
      );
      add('hand', caps('hand') && live, live ? 'raising a hand is disabled for your role' : 'class not live');
      add(
        'poll_answer',
        caps('poll') && live && !!ctx.db.t('polls').find(p => p.sessionId === s.id && p.status === 'open'),
        'no open poll or disabled for your role',
      );
      add(
        'start',
        staff && ['scheduled', 'open'].includes(s.status),
        staff ? 'class already started or ended' : 'staff only',
      );
      add('pause', staff && live, staff ? 'class is not live' : 'staff only');
      add('end', staff && (live || paused), staff ? 'class is not live' : 'staff only');
      add(
        'record_start',
        staff && live && !rec,
        staff ? (rec ? 'recording already running' : 'class is not live') : 'staff only',
      );
      add('record_stop', staff && !!rec, staff ? 'no recording is running' : 'staff only');
      add('breakouts', staff && live, staff ? 'class is not live' : 'staff only');
      add('leave', true);
      return { status: s.status, role: r.member.role, controls: C };
    });
  },
});
