// B9-093: attendance is computed from admission and departure events only; camera state must never change the result (LC-229).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drillSvc, drillLive, drillEnd } from '../../../lib/b9.js';
const SVC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export default drillSvc({
  id: 'camera-neutral-attendance',
  code: 'B9-093',
  order: 2093,
  path: '/api/v1/b9/proof/camera-neutral',
  closes: {
    'LC-229': [
      'B',
      'A drill proves camera events do not change attendance; the attendance source files are scanned for camera/video/face terms',
    ],
  },
  name: 'Camera-neutral attendance proof: camera on or off never changes attendance',
  summary:
    'In a drill class one student is admitted, leaves, reconnects and leaves again. Attendance is computed, then camera-off and camera-on events are written for the same minutes and it is computed again: connected time, input hash and derived status must be identical. The attendance engine and status rules are also scanned for any mention of camera, video or face.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: ['ST010'], title: 'DRILL camera-neutral' });
    try {
      const sid = d.session.id,
        u = d.students[0].id,
        t0 = Date.now() - 1800000;
      const ev = (type, ts) => ctx.db.t('mevents').insert({ sessionId: sid, userId: u, type, ts });
      ev('admitted', t0);
      ev('left', t0 + 600000);
      ev('reconnected', t0 + 700000);
      ev('left', t0 + 1500000);
      const asOf = t0 + 1600000;
      const A = ctx.attendance.compute(sid, u, asOf);
      for (const [s, ts] of [
        ['camera_off', t0 + 100000],
        ['camera_on', t0 + 400000],
        ['camera_off', t0 + 800000],
      ])
        ctx.db.t('media_events').insert({ sessionId: sid, userId: u, state: s, ts });
      const B = ctx.attendance.compute(sid, u, asOf);
      chk('connected time is the two merged intervals', 1400000, A.attendedMs, A.attendedMs === 1400000);
      chk(
        'connected time unchanged by camera events',
        A.attendedMs,
        B.attendedMs,
        A.attendedMs === B.attendedMs,
      );
      chk(
        'input hash unchanged',
        'same',
        A.inputHash === B.inputHash ? 'same' : 'different',
        A.inputHash === B.inputHash,
      );
      const sa = ctx.attendanceStatus.derive(d.session, d.cls, A),
        sb = ctx.attendanceStatus.derive(d.session, d.cls, B);
      chk('derived status unchanged', sa, sb, sa === sb);
      for (const f of ['i01-attendance-engine.js', 'i02-attendance-status.js']) {
        const src = fs.readFileSync(path.join(SVC, f), 'utf8');
        const hit = /camera|video|face|webcam/i.exec(src);
        chk(`${f} never mentions camera or video`, 'no match', hit ? hit[0] : 'no match', !hit);
      }
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
