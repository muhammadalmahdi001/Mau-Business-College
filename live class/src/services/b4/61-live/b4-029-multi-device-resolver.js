// B4-029: lists students detected on more than one device and lets staff reset that student's connections so only one remains.
import { svc, get, act, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'multi-device-resolver',
  code: 'B4-029',
  group: 'live',
  order: 239,
  scope: 'session',
  who: ['staff'],
  st: 'P',
  limit:
    'a reset closes all of the student’s connections; the student reconnects with whichever device they open first, so staff cannot choose which device survives',
  name: 'Multi-device resolver: find duplicate-device students and reset their connections',
  summary:
    'Reads multi_device_detected events for this class (count of times and latest time per student). The reset action closes every live connection of that student and records it in the audit ledger; they can rejoin immediately on one device.',
  actions: [
    get(
      'Duplicates',
      '/api/v1/sessions/:sid/b4/multi-device',
      tbl(
        'students',
        'userId|Id',
        'name|Student',
        'times|Detections',
        'lastAt|Last seen|time',
        'devices|Devices',
      ),
      { auto: true },
    ),
    act(
      'reset',
      'Reset a student’s connections',
      'POST',
      '/api/v1/sessions/:sid/b4/multi-device/:uid/reset',
      { type: 'kv', path: '' },
      {
        fields: [{ name: 'uid', label: 'Student id (from the list)', type: 'text' }],
        confirm: 'Close all connections of this student?',
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/multi-device', { need: 'staff' }, r => {
      const by = new Map();
      for (const e of ctx.db
        .t('mevents')
        .where(e => e.sessionId === r.session.id && e.type === 'multi_device_detected')) {
        const x = by.get(e.userId) || {
          userId: e.userId,
          name: ctx.kit.userName(e.userId),
          times: 0,
          lastAt: 0,
          devices: 0,
        };
        x.times++;
        x.lastAt = Math.max(x.lastAt, e.ts);
        x.devices = Math.max(x.devices, e.meta?.devices || 2);
        by.set(e.userId, x);
      }
      return { students: [...by.values()].sort((a, c) => c.times - a.times) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b4/multi-device/:uid/reset', { need: 'staff' }, r => {
      const m =
        ctx.seats.memberAny?.(r.session.id, r.params.uid) ||
        ctx.kit.membersOf(r.session.id, x => x.userId === r.params.uid)[0];
      ctx.kit.need(!!m && m.role === 'student', 404, 'student_not_in_class');
      ctx.rt.kickUser(r.params.uid, r.session.id);
      ctx.log.audit(r, 'b4.connections.reset', { userId: r.params.uid });
      return { ok: true, userId: r.params.uid };
    });
  },
});
