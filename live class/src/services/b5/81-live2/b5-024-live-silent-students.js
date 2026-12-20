// B5-024: students who have been in the room for a while but have not interacted at all yet, so the lead can invite them in.
import { svc, get, tbl, lib } from '../../../lib/b5.js';
export default svc({
  id: 'live-silent-students',
  code: 'B5-024',
  group: 'live2',
  scope: 'session',
  order: 329,
  who: ['staff'],
  name: 'Silent students now: present for N minutes with zero interactions',
  summary:
    'Active students whose join was at least N minutes ago (default 15) and who have no chat message, poll answer, question, reaction or hand in this class. Names only, for gentle cold-calling; it never penalises anyone.',
  actions: [
    get(
      'Who is quiet',
      '/api/v1/sessions/:sid/b5/silent-now',
      tbl('rows', 'name|Student', 'inRoomMin|In room (min)'),
      {
        auto: true,
        fields: [{ name: 'min', label: 'Minutes in room', type: 'number', default: 15, optional: true }],
      },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/silent-now', { need: 'staff' }, r => {
      const min = D.int(r.query.min, 15, 1, 240);
      const now = Date.now();
      const I = D.interactions(r.session.id);
      const rows = ctx.kit
        .membersOf(
          r.session.id,
          m =>
            m.role === 'student' &&
            m.state === 'active' &&
            m.joinedAt &&
            now - m.joinedAt >= min * 60000 &&
            !(I.get(m.userId) > 0),
        )
        .map(m => ({ name: m.displayName, inRoomMin: Math.round((now - m.joinedAt) / 60000) }))
        .sort((a, b) => b.inRoomMin - a.inRoomMin);
      return { min, rows, count: rows.length };
    });
  },
});
