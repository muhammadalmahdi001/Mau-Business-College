// Known-answer tests for B9-013..B9-024 (attendance). Nine ended classes of the BUS cohort, 60..46 days ago.
import { mkClass, ended, mkAtt, HOUR } from '../lib/mk8.js';
import { isolate, past, rowOf } from '../lib/iso9.js';
import { dowName } from '../../src/lib/b9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const nm = e => ctx.kit.userName(ctx.identity.ensure(e).id);
  const C = '?cohortId=C2026-BUS';
  const cls = mkClass(ctx, { cohort: 'C2026-BUS', title: 'B9 attend', lead: 'TR001' });
  const off = [0, 1, 2, 3, 4, 5, 6, 7, 14];
  const S = off.map(o => ended(ctx, cls, past(60 - o), 60));
  const code = { P: 'present', A: 'absent', E: 'excused', L: 'late' };
  const pat = {
    ST016: 'PPPPPPPPP',
    ST017: 'PPPPAAAAA',
    ST018: 'APPPPPPPP',
    ST019: 'AAAAAAAAA',
    ST020: 'PAPAPAPAP',
    ST021: 'APPPPPPAA',
    ST022: 'PEAAPPPPP',
    ST023: 'PEPPPPPPP',
    ST024: 'PPPPPPPPP',
    ST025: 'PAAAAAAAA',
  };
  const att = {};
  for (const [e, p] of Object.entries(pat))
    [...p].forEach((c, i) => {
      const o = {};
      if (e === 'ST017' && i === 0) o.attendedMs = 20 * 60000;
      att[e + i] = mkAtt(ctx, S[i], e, code[c], o);
    });
  ctx.db.t('attendance').update(att.ST0241.id, { technicalStatus: 'absent', officialStatus: 'excused' });
  const inc = ctx.db.t('incidents').insert({
    sessionId: S[2].id,
    kind: 'technical',
    status: 'open',
    text: 'drill outage',
    severity: 'medium',
  });
  mkAtt(ctx, S[2], 'ST026', 'absent', { gapMs: 120000 });
  // B9-013
  let r = (await A('/api/v1/b9/attend/thin-presence?sinceDays=90')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm('ST017') &&
      r.rows[0].sharePct === 33.3 &&
      r.rows[0].attendedMin === 20,
    'B9-013 only ST017’s 20 of 60 minutes is flagged: ' + JSON.stringify(r.rows),
  );
  // B9-014
  r = (await A('/api/v1/b9/attend/overrides?sinceDays=90')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm('ST024') &&
      r.rows[0].from === 'absent' &&
      r.rows[0].to === 'excused' &&
      r.directions['absent → excused'] === 1,
    'B9-014 the one override is absent → excused: ' + JSON.stringify(r.rows),
  );
  // B9-015
  r = (await A('/api/v1/b9/attend/perfect' + C)).j;
  const names = r.rows
    .map(x => x.student)
    .sort()
    .join('|');
  ok(
    names === [nm('ST016'), nm('ST023'), nm('ST024')].sort().join('|'),
    'B9-015 perfect roll is ST016, ST023 (excused ignored) and ST024 (override): ' + names,
  );
  ok(
    rowOf(r.rows, 'student', nm('ST023')).excused === 1 &&
      rowOf(r.rows, 'student', nm('ST016')).attended === 9,
    'B9-015 counts correct',
  );
  // B9-016
  r = (await A('/api/v1/b9/attend/excuse-follow-through' + C)).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm('ST022') &&
      r.rows[0].classesSince === 7 &&
      r.rows[0].attendedSince === 5,
    'B9-016 only ST022 (excused, then two absences) flagged: ' + JSON.stringify(r.rows),
  );
  // B9-017
  r = (await A('/api/v1/b9/attend/first-class-noshows' + C)).j;
  ok(
    rowOf(r.rows, 'student', nm('ST018'))?.verdict === 'started late' &&
      rowOf(r.rows, 'student', nm('ST018')).laterAttended === 8 &&
      rowOf(r.rows, 'student', nm('ST019'))?.verdict === 'never started' &&
      rowOf(r.rows, 'student', nm('ST021'))?.laterAttended === 6 &&
      !rowOf(r.rows, 'student', nm('ST016')),
    'B9-017 started late / never started / came later detected: ' +
      JSON.stringify(r.rows.map(x => [x.student, x.verdict, x.laterAttended])),
  );
  // B9-018
  r = (await A('/api/v1/b9/attend/never-attended' + C)).j;
  ok(
    rowOf(r.rows, 'student', nm('ST019'))?.counted === 9 &&
      rowOf(r.rows, 'student', nm('ST019')).records === 9 &&
      !rowOf(r.rows, 'student', nm('ST016')) &&
      r.rows.some(x => x.records === 0),
    'B9-018 ST019 (9 absences) and students with no record at all are listed, ST016 is not',
  );
  // B9-019
  r = (await A('/api/v1/b9/attend/weekday-absences' + C)).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm('ST021') &&
      r.rows[0].day === dowName(S[0].actualStart) &&
      r.rows[0].onDay === 3 &&
      r.rows[0].sharePct === 100,
    'B9-019 ST021 misses the same weekday three times: ' + JSON.stringify(r.rows),
  );
  // B9-020
  r = (await A('/api/v1/b9/attend/confidence-band' + C)).j;
  ok(
    rowOf(r.rows, 'student', nm('ST017'))?.verdict === 'certainly below' &&
      rowOf(r.rows, 'student', nm('ST020'))?.verdict === 'possibly below' &&
      !rowOf(r.rows, 'student', nm('ST016')) &&
      rowOf(r.rows, 'student', nm('ST017')).highPct < 75,
    'B9-020 4/9 certainly below 75%, 5/9 only possibly: ' +
      JSON.stringify(r.rows.map(x => [x.student, x.lowPct, x.highPct, x.verdict])),
  );
  // B9-021
  r = (await A('/api/v1/b9/attend/flip-rate' + C)).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm('ST020') &&
      r.rows[0].flips === 8 &&
      r.rows[0].rate === 1 &&
      r.rows[0].attendedPct === 55.6,
    'B9-021 alternating ST020 flips 8 of 8: ' + JSON.stringify(r.rows),
  );
  // B9-022
  r = (await A('/api/v1/b9/attend/last-seen' + C + '&days=14')).j;
  const ls = rowOf(r.rows, 'student', nm('ST025'));
  ok(
    ls &&
      ls.classesSince === 8 &&
      ls.daysAgo >= 59 &&
      ls.daysAgo <= 60 &&
      /^unseen/.test(ls.flag) &&
      r.rows[0].flag === 'never seen',
    'B9-022 ST025 last attended the first class 60 days ago; never-seen students listed first: ' +
      JSON.stringify(ls),
  );
  // B9-023
  r = (await A('/api/v1/b9/attend/incident-excusals')).j;
  ok(
    r.rows.length === 1 && r.rows[0].student === nm('ST026') && r.rows[0].gapMin === 2,
    'B9-023 only the absent student with a connection gap in the incident class is proposed: ' +
      JSON.stringify(r.rows),
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b9/attend/incident-excusals')).s === 403,
    'B9-023 student refused',
  );
  const sub = await call(tr.token, 'POST', '/api/v1/b9/attend/incident-excusals', {});
  ok(
    sub.s === 200 &&
      sub.j.result.filed === 1 &&
      ctx.db.t('att_corrections').count(x => x.status === 'pending' && x.toStatus === 'excused') === 1,
    'B9-023 submit files one pending correction: ' + JSON.stringify(sub.j),
  );
  ok(
    (await A('/api/v1/b9/attend/incident-excusals')).j.rows.length === 0,
    'B9-023 filed proposals are not proposed again',
  );
  // B9-024
  r = (await A('/api/v1/b9/attend/monthly-mix' + C)).j;
  const tot = r.rows.reduce((a, x) => a + x.records, 0);
  ok(
    tot === ctx.db.t('attendance').count() &&
      r.rows.every(
        x => Math.abs(x.presentPct + x.latePct + x.leftPct + x.excusedPct + x.absentPct - 100) < 0.5,
      ),
    'B9-024 monthly records add up to every attendance row and percentages to 100: ' + tot,
  );
}
