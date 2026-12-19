// B5-025: seats left against the class's participant limit and, from the last five minutes of joins, how soon the room would fill.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'capacity-headroom',
  code: 'B5-025',
  group: 'live2',
  scope: 'session',
  order: 330,
  who: ['staff'],
  name: 'Capacity headroom: seats left and time to full at the current join rate',
  summary:
    'Active members ÷ the class’s maximum participants. Join rate = members who joined in the last 5 minutes ÷ 5. “Full in” is seats left ÷ that rate; blank when nobody is joining.',
  actions: [get('Headroom', '/api/v1/sessions/:sid/b5/headroom', kv(), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/headroom', { need: 'staff' }, r => {
      const max = r.cls.policy?.maxParticipants ?? 21;
      const now = Date.now();
      const act = ctx.kit.membersOf(r.session.id, m => m.state === 'active');
      const recent = ctx.kit.membersOf(r.session.id, m => m.joinedAt && now - m.joinedAt <= 300000).length;
      const rate = recent / 5;
      const left = Math.max(0, max - act.length);
      return {
        max,
        active: act.length,
        seatsLeft: left,
        joinsPerMin: Math.round(rate * 100) / 100,
        fullInMin: left && rate ? Math.round((left / rate) * 10) / 10 : left ? null : 0,
        state: left === 0 ? 'full' : left <= Math.ceil(max * 0.1) ? 'nearly full' : 'open',
      };
    });
  },
});
