import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = (name, buf) => {
  const f = path.join(os.tmpdir(), 'b3t-' + Date.now() + '-' + name);
  fs.writeFileSync(f, buf);
  return f;
};
const has = c => {
  try {
    execFileSync('which', [c]);
    return true;
  } catch {
    return false;
  }
};
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, tr2, st1, adm, ids, sid } = W;
  const bin = { binary: true };
  let r = await call(tr.token, 'GET', '/api/v1/b3/reports/attendance.pdf?cohortId=C2026-ICT', undefined, bin);
  ok(
    r.s === 200 && r.buf.subarray(0, 5).toString() === '%PDF-' && /pdf/.test(r.h.get('content-type')),
    'attendance pdf served',
  );
  if (has('qpdf')) {
    const f = tmp('a.pdf', r.buf);
    let out = '';
    try {
      out = execFileSync('qpdf', ['--check', f]).toString();
    } catch (e) {
      out = String(e.stdout || e.message);
    }
    ok(/No syntax or stream encoding errors/.test(out), 'qpdf check passes');
  }
  if (has('pdftotext')) {
    const t = execFileSync('pdftotext', [tmp('b.pdf', r.buf), '-']).toString();
    ok(
      /Attendance register: C2026-ICT/.test(t) && /Student 2/.test(t),
      'pdf text contains title and student',
    );
  }
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/attendance.pdf?cohortId=C2026-BUS', undefined, bin);
  ok(r.s === 403, 'trainer without BUS access denied');
  r = await call(st1.token, 'GET', '/api/v1/b3/reports/attendance.pdf?cohortId=C2026-ICT', undefined, bin);
  ok(r.s === 403, 'student denied register');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${W.sid}/b3/report.pdf`, undefined, bin);
  ok(r.s === 200 && r.buf.subarray(0, 5).toString() === '%PDF-', 'session report pdf');
  if (has('pdftotext')) {
    const t = execFileSync('pdftotext', [tmp('c.pdf', r.buf), '-']).toString();
    ok(/Class report/.test(t) && /Attendance/.test(t), 'session pdf text');
  }
  r = await call(
    tr.token,
    'POST',
    '/api/v1/b3/export/pdf',
    {
      title: 'T',
      rows: [
        { a: 1, b: 'x(y)\\z' },
        { a: 2, b: 'é ü' },
      ],
    },
    bin,
  );
  ok(r.s === 200 && r.buf.length > 500, 'table to pdf with special chars');
  if (has('qpdf')) {
    let out = '';
    try {
      out = execFileSync('qpdf', ['--check', tmp('d.pdf', r.buf)]).toString();
    } catch (e) {
      out = String(e.stdout);
    }
    ok(/No syntax/.test(out), 'special-char pdf valid');
  }
  r = await call(tr.token, 'POST', '/api/v1/b3/export/pdf', {
    title: 'T',
    rows: Array.from({ length: 2001 }, () => ({})),
  });
  ok(r.s === 400, 'row limit enforced');
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/attendance.xlsx?cohortId=C2026-ICT', undefined, bin);
  ok(r.s === 200 && r.buf[0] === 0x50 && r.buf[1] === 0x4b, 'xlsx is a zip');
  const xf = tmp('a.xlsx', r.buf);
  if (has('unzip')) {
    const t = execFileSync('unzip', ['-t', xf]).toString();
    ok(/No errors detected/.test(t), 'unzip -t clean');
  }
  if (has('python3')) {
    try {
      const o = execFileSync('python3', [
        '-c',
        `import openpyxl,sys;wb=openpyxl.load_workbook(sys.argv[1]);print(wb.sheetnames);ws=wb['Summary'];print(ws.max_row, ws.cell(2,8).value)`,
        xf,
      ]).toString();
      ok(
        /'Register', 'Summary'/.test(o) && /\n\d+ [\d.]+/.test(o),
        'openpyxl reads both sheets, numeric rate: ' + o.replace(/\n/g, ' '),
      );
    } catch (e) {
      if (!/No module/.test(String(e.stderr))) ok(false, 'openpyxl failed ' + String(e.stderr).slice(0, 120));
    }
  }
  r = await call(
    tr.token,
    'POST',
    '/api/v1/b3/export/xlsx',
    { title: 'A/B?', rows: [{ n: 1, s: '=1+1' }] },
    bin,
  );
  ok(r.s === 200, 'table to xlsx');
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/attendance-long.csv?cohortId=C2026-ICT');
  r = await call(
    tr.token,
    'GET',
    '/api/v1/b3/reports/attendance-long.csv?cohortId=C2026-ICT',
    undefined,
    bin,
  );
  ok(
    r.s === 200 && r.buf[0] === 0xef && r.buf[1] === 0xbb && r.buf.toString().split('\n').length > 100,
    'long csv with BOM',
  );
  ctx.db.t('users').update(ctx.identity.ensure('ST005').id, { name: '=HYPERLINK("http://x")' });
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/attendance-long.csv?cohortId=C2026-ICT');
  ok(r.j.includes("'=HYPERLINK") && !/,=HYPERLINK/.test(r.j), 'formula injection neutralised');
  ctx.db.t('users').update(ctx.identity.ensure('ST005').id, { name: 'Student 5' });
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/trainer-scorecard');
  ok(
    r.s === 200 &&
      r.j.cards.length === 1 &&
      r.j.cards[0].name === 'Wanjiru Kamau' &&
      r.j.cards[0].classes === 8,
    'trainer sees own scorecard only: ' + JSON.stringify(r.j.cards.map(c => c.classes)),
  );
  r = await call(adm.token, 'GET', '/api/v1/b3/reports/trainer-scorecard');
  ok(r.j.cards.length === 2, 'admin sees both trainers');
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/cohort-card?cohortId=C2026-ICT');
  ok(
    r.s === 200 && r.j.students === 25 && r.j.classesHeld === 8,
    'cohort card counts: ' + r.j.students + '/' + r.j.classesHeld,
  );
  r = await call(tr.token, 'GET', '/api/v1/b3/reports/cohort-card.pdf?cohortId=C2026-ICT', undefined, bin);
  ok(r.s === 200 && r.buf.subarray(0, 4).toString() === '%PDF', 'cohort card pdf');
  r = await call(adm.token, 'GET', '/api/v1/b3/reports/kpi-series?weeks=12');
  ok(
    r.s === 200 && r.j.weeks.length >= 2 && r.j.weeks.reduce((a, w) => a + w.classes, 0) === 14,
    'kpi series covers 14 seeded classes: ' + r.j.weeks.reduce((a, w) => a + w.classes, 0),
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${W.sid}/b3/feedback-analysis`);
  ok(r.s === 200 && r.j.responses > 3 && r.j.clarity.avg >= 1, 'feedback analysis');
  ctx.db
    .t('feedback')
    .where(f => f.sessionId === ids.sessions[0])
    .slice(2)
    .forEach(f => ctx.db.t('feedback').remove(f.id));
  r = await call(tr.token, 'GET', `/api/v1/sessions/${ids.sessions[0]}/b3/feedback-analysis`);
  ok(r.j.responses <= 2 && !r.j.clarity, 'under 3 responses withheld');
  await ctx.kit.automations.get('report-scheduler').run(true);
  r = await call(adm.token, 'GET', '/api/v1/b3/reports/term-summary?from=2020-01-01&to=2030-01-01');
  ok(
    r.s === 200 && r.j.cohorts.length === 2 && r.j.cohorts.every(c => c.held > 0 && c.hoursDelivered > 0),
    'term summary',
  );
  r = await call(adm.token, 'GET', '/api/v1/b3/reports/term-summary?from=2030-01-01&to=2020-01-01');
  ok(r.s === 400, 'bad range rejected');
  r = await call(adm.token, 'GET', '/api/v1/b3/openapi.json');
  const spec = typeof r.j === 'string' ? JSON.parse(r.j) : r.j;
  ok(
    spec.openapi === '3.0.3' &&
      Object.keys(spec.paths).length > 300 &&
      spec.paths['/api/v1/auth/login'].post.security === undefined &&
      spec.paths['/api/v1/sessions/{sid}/b3/report.pdf'].get.parameters[0].name === 'sid',
    'openapi from route table: ' + Object.keys(spec.paths).length + ' paths',
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${W.sid}/b3/roll-sheet`);
  ok(
    r.s === 200 && /Roll sheet/.test(r.j) && (r.j.match(/<tr>/g) || []).length === 26,
    'roll sheet 25 students + header',
  );
  r = await call(st1.token, 'GET', `/api/v1/sessions/${W.sid}/b3/roll-sheet`);
  ok(r.s === 403, 'student denied roll sheet');
}
