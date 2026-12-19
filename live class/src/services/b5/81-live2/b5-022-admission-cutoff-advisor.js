// B5-022: suggests a late-join cutoff from how late this cohort's students really arrived in past classes, and compares it with the class policy.
import { svc, get, kv, lib, quant, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'admission-cutoff-advisor',
  code: 'B5-022',
  group: 'live2',
  scope: 'session',
  order: 327,
  who: ['staff'],
  name: 'Admission cut-off advisor: late-join limit from historical arrival times',
  summary:
    'Takes first-admission delays from the cohort’s past ended classes (attended records only), reports the 50th/90th/95th percentile and the share who would have been shut out by this class’s current late-join minutes. Suggests the 90th percentile rounded up to 5 minutes.',
  actions: [get('Advise', '/api/v1/sessions/:sid/b5/cutoff-advice', kv(), { auto: true })],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/cutoff-advice', { need: 'staff' }, r => {
      const cohort = D.cohortOf(r.session);
      const pol = r.cls.policy || {};
      const d = [];
      for (const s of ctx.kit.endedSessions({ cohortId: cohort })) {
        if (s.id === r.session.id) continue;
        for (const a of ctx.kit.attendanceOf(s.id)) {
          if (!ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))) continue;
          const m = ctx.kit.lateMin(s, a);
          if (m !== null) d.push(m);
        }
      }
      if (d.length < 10)
        return {
          samples: d.length,
          note: 'need at least 10 historical arrivals',
          currentLateMin: pol.lateMin ?? null,
        };
      const p90 = quant(d, 0.9);
      const sug = Math.max(5, Math.ceil(p90 / 5) * 5);
      const cur = pol.lateMin ?? null;
      const shut = cur === null ? null : r1((100 * d.filter(x => x > cur).length) / d.length);
      return {
        samples: d.length,
        p50: r1(quant(d, 0.5)),
        p90: r1(p90),
        p95: r1(quant(d, 0.95)),
        currentLateMin: cur,
        shareShutOutByCurrentPct: shut,
        suggestedLateMin: sug,
        advice:
          cur !== null && sug > cur
            ? `Raise the late-join window from ${cur} to ${sug} minutes to admit 90% of usual arrivals.`
            : 'Current window already covers the usual arrivals.',
      };
    });
  },
});
