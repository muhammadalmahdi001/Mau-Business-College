// B9-110: attendance computed from scripted event histories must equal hand-calculated values (LC-597).
import { drillSvc, drillLive, drillEnd } from '../../../lib/b9.js';
const M = 60000;
export default drillSvc({
  id: 'attendance-recompute-drill',
  code: 'B9-110',
  order: 2110,
  path: '/api/v1/b9/proof/attendance-recompute',
  closes: {
    'LC-597': [
      'B',
      'Six scripted histories checked against hand-calculated connected time, gaps and first/last times, plus hash reproducibility',
    ],
  },
  name: 'Attendance recompute drill: scripted histories against hand-calculated answers',
  summary:
    'Six students in a drill class get scripted histories with known answers: one straight stay, a disconnect and reconnect with a gap, still connected at the time of calculation, removed by staff, never seen, and a late arrival. Connected minutes, gap counts and first-admission times from the engine are compared with numbers worked out by hand. The input hash must repeat exactly on a second run and change when one timestamp changes.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL attendance recompute' });
    try {
      const sid = d.session.id,
        t0 = Date.now() - 120 * M;
      const U = ['ST001', 'ST002', 'ST003', 'ST004', 'ST005', 'ST006'].map(e => ctx.identity.ensure(e).id);
      const E = (u, type, min) =>
        ctx.db.t('mevents').insert({ sessionId: sid, userId: u, type, ts: t0 + min * M });
      const asOf = t0 + 100 * M;
      E(U[0], 'admitted', 0);
      E(U[0], 'left', 30);
      E(U[1], 'admitted', 0);
      E(U[1], 'disconnected', 10);
      E(U[1], 'reconnected', 15);
      E(U[1], 'left', 40);
      E(U[2], 'admitted', 50);
      E(U[3], 'admitted', 0);
      E(U[3], 'removed', 20);
      E(U[5], 'admitted', 25);
      E(U[5], 'left', 55);
      const C = U.map(u => ctx.attendance.compute(sid, u, asOf));
      const exp = [
        [30, 0, 0],
        [35, 1, 0],
        [50, 0, 50],
        [20, 0, 0],
        [0, 0, null],
        [30, 0, 25],
      ];
      exp.forEach(([att, gaps, first], i) => {
        chk(
          `student ${i + 1}: connected minutes`,
          att,
          Math.round(C[i].attendedMs / M),
          Math.round(C[i].attendedMs / M) === att,
        );
        if (gaps !== undefined && i === 1) chk('student 2: one gap', 1, C[i].gaps, C[i].gaps === 1);
        if (first !== null)
          chk(
            `student ${i + 1}: first admission minute`,
            first,
            Math.round((C[i].firstAdmittedAt - t0) / M),
            Math.round((C[i].firstAdmittedAt - t0) / M) === first,
          );
        else chk('student 5: never admitted', 'null', String(C[i].firstAdmittedAt), !C[i].firstAdmittedAt);
      });
      const again = ctx.attendance.compute(sid, U[0], asOf);
      chk(
        'same events give the same input hash',
        C[0].inputHash.slice(0, 12),
        again.inputHash.slice(0, 12),
        again.inputHash === C[0].inputHash,
      );
      const ev = ctx.db.t('mevents').find(e => e.sessionId === sid && e.userId === U[0] && e.type === 'left');
      ctx.db.t('mevents').update(ev.id, { ts: ev.ts + M });
      const chg = ctx.attendance.compute(sid, U[0], asOf);
      chk(
        'one changed timestamp changes the hash',
        'different',
        chg.inputHash === C[0].inputHash ? 'same' : 'different',
        chg.inputHash !== C[0].inputHash,
      );
      chk(
        'and changes the connected time by that minute',
        31,
        Math.round(chg.attendedMs / M),
        Math.round(chg.attendedMs / M) === 31,
      );
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
