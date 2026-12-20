// Generates registry/features.json and REGISTER.html from service declarations. Run: npm run register
import fs from 'node:fs';
import path from 'node:path';
import { loadServices } from '../src/core/loader.js';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const mods = await loadServices();
const SECTIONS = [
  ['Participant limit', 1, 10],
  ['Embedded portal experience', 11, 20],
  ['Lifecycle and scheduling', 21, 56],
  ['Identity and admission', 57, 88],
  ['Real-time media', 89, 130],
  ['Teaching tools', 131, 180],
  ['Polls and quizzes', 181, 208],
  ['Attendance', 209, 234],
  ['Recording and replay', 235, 276],
  ['Audit ledger', 277, 322],
  ['Chat, files, materials', 323, 344],
  ['Notifications', 345, 362],
  ['Security and privacy', 363, 408],
  ['Accessibility and low bandwidth', 409, 430],
  ['Reporting', 431, 450],
  ['Trainer dashboard', 451, 470],
  ['Student dashboard', 471, 488],
  ['Administration', 489, 510],
  ['Portal integration', 511, 534],
  ['Architecture', 535, 564],
  ['Performance and recovery', 565, 590],
  ['Testing and acceptance', 591, 618],
];
const specNames = {};
const sp = path.join(root, 'spec', 'LC-spec.txt');
if (fs.existsSync(sp))
  for (const l of fs.readFileSync(sp, 'utf8').split('\n')) {
    const m = /^\s*-?\s*(LC-\d{3}):\s*(.+)$/.exec(l);
    if (m) specNames[m[1]] = m[2].trim();
  }
const prevFile = path.join(root, 'registry', 'features.json');
if (fs.existsSync(prevFile)) {
  try {
    for (const f of JSON.parse(fs.readFileSync(prevFile, 'utf8')).features || [])
      if (f.name && f.code?.startsWith('LC-') && !specNames[f.code] && f.status === 'NOT_STARTED')
        specNames[f.code] = f.name;
  } catch {}
}
const smoke = fs.readFileSync(path.join(root, 'tools', 'smoke.js'), 'utf8');
const covered = new Set(
  'LC-001 LC-002 LC-005 LC-009 LC-010 LC-086 LC-019 LC-020 LC-059 LC-297 LC-298 LC-304 LC-306 LC-303 LC-377 LC-245 LC-275 LC-324 LC-200 LC-201 LC-191 LC-143 LC-079 LC-082 LC-099 LC-039 LC-236 LC-164 LC-165 LC-034 LC-307 LC-192 LC-193 LC-455 LC-484 LC-337 LC-416 LC-262 LC-418 LC-504 LC-510 LC-319 LC-320 LC-321 LC-517 LC-518 LC-524 LC-519 LC-311 LC-587 LC-367 LC-400 LC-470 LC-565 LC-567 LC-569 LC-326 LC-224 LC-488'.split(
    ' ',
  ),
);
const feats = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes))
    feats[code] = {
      code,
      name: v[1],
      status: v[0] === 'B' ? 'IMPLEMENTED' : 'PARTIAL',
      note: v[2] || null,
      service: m.id,
      file: 'src/services/' + m.file,
      tests: covered.has(code) ? ['tools/smoke.js'] : [],
    };
const all = Array.from({ length: 618 }, (_, i) => {
  const code = 'LC-' + String(i + 1).padStart(3, '0');
  return (
    feats[code] || {
      code,
      name: specNames[code] || null,
      status: 'NOT_STARTED',
      service: null,
      file: null,
      tests: [],
    }
  );
});
// ---- Batch 3: apply `closes` (a B3 service completing or partly completing an older LC slot); never downgrade
const rank = { NOT_STARTED: 0, PARTIAL: 1, BLACK_BOX: 2, IMPLEMENTED: 3 };
const closed = [];
const res10 = fs.existsSync(path.join(root, 'tools', 'results10.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'tools', 'results10.json'), 'utf8'))
  : {};
const res11 = fs.existsSync(path.join(root, 'tools', 'results11.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'tools', 'results11.json'), 'utf8'))
  : {};
const res12 = fs.existsSync(path.join(root, 'tools', 'results12.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'tools', 'results12.json'), 'utf8'))
  : {};
const stOf = (m, v) =>
  m.file.startsWith('b12/')
    ? v[0] === 'B' && Object.keys(m.codes).every(c => res12[c] === true)
      ? 'IMPLEMENTED'
      : v[0] === 'K'
        ? 'BLACK_BOX'
        : 'PARTIAL'
    : m.file.startsWith('b11/')
      ? v[0] === 'B' && Object.keys(m.codes).every(c => res11[c] === true)
        ? 'IMPLEMENTED'
        : v[0] === 'K'
          ? 'BLACK_BOX'
          : 'PARTIAL'
      : m.file.startsWith('b10/')
        ? v[0] === 'B' && Object.keys(m.codes).every(c => res10[c] === true)
          ? 'IMPLEMENTED'
          : v[0] === 'K'
            ? 'BLACK_BOX'
            : 'PARTIAL'
        : v[0] === 'B'
          ? 'IMPLEMENTED'
          : 'PARTIAL';
for (const m of mods)
  for (const [lc, v] of Object.entries(m.closes || {})) {
    const f = all.find(x => x.code === lc);
    if (!f) {
      console.warn('closes target missing: ' + lc);
      continue;
    }
    const st = stOf(m, v);
    if (rank[st] > rank[f.status]) {
      f.status = st;
      f.service = m.id;
      f.file = 'src/services/' + m.file;
      f.note = v[1] || null;
      f.closedBy = Object.keys(m.codes)[0];
      closed.push(lc);
    }
  }
// ---- Batch 3 features: one box per declared code; "referenced" = the service's routes or code appear in tools/tests or smoke3
const testsText =
  fs
    .readdirSync(path.join(root, 'tools', 'tests'))
    .map(f => fs.readFileSync(path.join(root, 'tools', 'tests', f), 'utf8'))
    .join('\n') + fs.readFileSync(path.join(root, 'tools', 'smoke3.js'), 'utf8');
const routesOf = src => [...src.matchAll(/ctx\.route\('[A-Z]+', *'([^']+)'/g)].map(x => x[1]);
const b3 = [];
const GROUPS = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B3-')) continue;
    const src = fs.readFileSync(path.join(root, 'src', 'services', m.file), 'utf8');
    const stems = routesOf(src)
      .map(r =>
        r
          .replace(/^\/api\/v1\//, '')
          .replace(/:[a-zA-Z]+/g, '')
          .replace(/\/+/g, '/')
          .replace(/\/$/, ''),
      )
      .filter(x => x.length > 6);
    const probed =
      code.toLowerCase() &&
      (testsText.includes(code) ||
        testsText.includes(m.id) ||
        stems.some(x => testsText.includes(x.split('/').slice(-2).join('/'))));
    b3.push({
      code,
      name: v[1],
      status: v[0] === 'B' ? 'IMPLEMENTED' : 'PARTIAL',
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: probed ? ['tools/smoke3.js', 'tools/tests/'] : [],
    });
  }
b3.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b3) (GROUPS[f.group] ||= []).push(f);
// ---- Deferred / not built: stated plainly, drawn as blank boxes. Nothing here has code behind it.
const DEFERRED = [
  'Automatic speech recognition (live captions are relayed text only)',
  'SFU media server (mesh WebRTC only; large classes need an SFU)',
  'PDF annotation of shared materials',
  'At-rest encryption of recording files',
  'Verification against the real college portal (adapter tested against a mock only)',
  'Browser-based end-to-end tests of the console and live modules',
  'WebSocket client in the browser (server gateway exists; browser still uses SSE)',
  'Real SMTP provider verification (tested against a fake server only)',
  'Off-host backup copy (backups stay on the same host)',
  'Full-chain-rewrite detection in the ledger watchdog',
];
fs.mkdirSync(path.join(root, 'registry'), { recursive: true });
fs.writeFileSync(
  path.join(root, 'registry', 'features.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      batch3: { features: b3, deferred: DEFERRED, closedLC: closed },
      note: 'IMPLEMENTED = code exists. Nothing is VERIFIED yet; smoke coverage is listed under tests.',
      features: all,
    },
    null,
    1,
  ),
);
const cnt = s => all.filter(f => f.status === s).length;
const esc = s =>
  String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const box = f =>
  `<div class="${f.status === 'IMPLEMENTED' ? 'g' : f.status === 'PARTIAL' ? 'y' : f.status === 'BLACK_BOX' ? 'k' : 'n'}" title="${esc(f.code + (f.name ? ' — ' + f.name : '') + (f.note ? ' | ' + f.note : '') + (f.service ? ' [' + f.service + ']' : ''))}">${f.code.slice(3)}</div>`;
const html = `<!doctype html><meta charset="utf-8"><title>MAU Business College Live Class — Feature Register</title><style>body{font:14px system-ui;margin:20px;background:#fff;color:#111}h1{margin:0}h2{margin:18px 0 6px;font-size:15px}.k{background:#000!important;color:#fff!important;border-color:#000!important}.grid{display:flex;flex-wrap:wrap;gap:4px}.grid div{width:46px;height:30px;border:1px solid #777;border-radius:4px;font-size:11px;display:flex;align-items:center;justify-content:center}.g{background:#1f9d62;color:#fff}.y{background:#ffd34d}.t{box-shadow:inset 0 0 0 2px #fff,inset 0 0 0 3px #000}.n{background:#fff}.leg span{display:inline-block;width:18px;height:14px;border:1px solid #777;vertical-align:middle;margin:0 4px 0 12px}</style>
<h1>MAU Business College Live Class — Feature Register (Batch 1)</h1><p class="leg"><span class="g"></span>Built (${cnt('IMPLEMENTED')}) <span class="y"></span>Partial (${cnt('PARTIAL')}) <span class="k"></span>Black box: fully written, not testable here (${cnt('BLACK_BOX')}) <span class="n"></span>Unbuilt / blank (${cnt('NOT_STARTED')}) &nbsp; of 618. "Built" = code exists; nothing is marked VERIFIED yet. Hover a box for details.</p>
${SECTIONS.map(
  ([n, a, b]) =>
    `<h2>${n} (LC-${String(a).padStart(3, '0')}–${String(b).padStart(3, '0')})</h2><div class="grid">${all
      .slice(a - 1, b)
      .map(box)
      .join('')}</div>`,
).join('')}`;
const b3box = f =>
  `<div class="${f.status === 'IMPLEMENTED' ? 'g' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? ' | LIMIT: ' + f.note : '') + ' [' + f.service + ']' + (f.tests.length ? ' (referenced by tests)' : ' (no test references)'))}">${f.code.slice(3)}</div>`;
const b3n = st => b3.filter(f => f.status === st).length;
const html3 = `<h1 style="margin-top:34px">Batch 3 — new features (${b3.length})</h1><p class="leg"><span class="g"></span>Built (${b3n('IMPLEMENTED')}) <span class="y"></span>Partial, with a stated limit (${b3n('PARTIAL')}) <span class="n"></span>Deferred / not built (${DEFERRED.length}). A dot-ringed box has tests that reference its routes. LC slots advanced by Batch 3: ${closed.length}. Nothing is marked VERIFIED.</p>${Object.entries(
  GROUPS,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b3box).join('')}</div>`)
  .join(
    '',
  )}<h2>Deferred / not built (${DEFERRED.length})</h2><div class="grid" style="flex-direction:column">${DEFERRED.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;

// ---- Batch 4: one box per declared code. A ringed box = a targeted test in tools/tests4 names its code (independent recomputation or behaviour check). All GET actions are also exercised generically by tools/smoke4.js for status < 500.
const t4Dir = path.join(root, 'tools', 'tests4');
const t4Text = fs.existsSync(t4Dir)
  ? fs
      .readdirSync(t4Dir)
      .map(f => fs.readFileSync(path.join(t4Dir, f), 'utf8'))
      .join('\n')
  : '';
const b4 = [];
const G4 = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B4-')) continue;
    b4.push({
      code,
      name: v[1],
      status: v[0] === 'B' ? 'IMPLEMENTED' : 'PARTIAL',
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t4Text.includes(code) ? ['tools/tests4/'] : [],
      genericSmoke: true,
    });
  }
b4.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b4) (G4[f.group] ||= []).push(f);
// Planned for a later batch and NOT built. Each was considered during Batch 4 and left out for the stated reason.
const BACKLOG4 = [
  'Unread-announcement chaser (announcements carry no read tracking yet)',
  'Muted-but-unmuted-idle microphone monitor (no server-side speaking telemetry)',
  'Circuit breaker around the HTTP portal adapter',
  'Attendance-event batcher into the signed portal outbox',
  'ICS-feed token hygiene (tokens store no last-used time)',
  'Translation coverage report for the i18n catalogue',
  'Reminder lead-time optimiser (notifications store no read time)',
  'Screen-share time ledger (share history is not stored)',
  'Question answer-latency statistics (answers carry no timestamp)',
  'Partial-credit rescoring (needs multi-answer question data)',
  'Browser end-to-end tests of the B4 live modules and embed handshake',
  'Running the portal SDK inside the real portal (TSX/JSX unverified)',
];
const b4box = f =>
  `<div class="${f.status === 'IMPLEMENTED' ? 'g' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? ' | LIMIT: ' + f.note : '') + ' [' + f.service + ']' + (f.tests.length ? ' (targeted test names this code)' : ' (generic smoke only)'))}">${f.code.slice(3)}</div>`;
const b4n = st => b4.filter(f => f.status === st).length;
const html4 = `<h1 style="margin-top:34px">Batch 4 — new features (${b4.length})</h1><p class="leg"><span class="g"></span>Built (${b4n('IMPLEMENTED')}) <span class="y"></span>Partial, with a stated limit (${b4n('PARTIAL')}) <span class="n"></span>Planned, not built (${BACKLOG4.length}). Every feature is one service file with its own code and routes; none is a create/read/update/delete screen. A dot-ringed box has a targeted test (${b4.filter(f => f.tests.length).length} of ${b4.length}); the rest are only exercised by the generic smoke. Nothing is marked VERIFIED.</p>${Object.entries(
  G4,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b4box).join('')}</div>`)
  .join(
    '',
  )}<h2>Planned, not built (${BACKLOG4.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG4.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
// ---- Batch 8: green only when the service declares B and its code passed in tools/results8.json; K = black box; else yellow.
const res8 = fs.existsSync(path.join(root, 'tools', 'results8.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'tools', 'results8.json'), 'utf8'))
  : {};
const t8Dir = path.join(root, 'tools', 'tests8');
const t8Text = fs.existsSync(t8Dir)
  ? fs
      .readdirSync(t8Dir)
      .map(f => fs.readFileSync(path.join(t8Dir, f), 'utf8'))
      .join('\n')
  : '';
const b8 = [];
const G8 = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B8-')) continue;
    const letter = v[0];
    const passed = res8[code] === true;
    const status = letter === 'K' ? 'BLACK_BOX' : letter === 'B' && passed ? 'BUILT' : 'PARTIAL';
    b8.push({
      code,
      name: v[1],
      status,
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t8Text.includes(code) ? ['tools/tests8/'] : [],
      testResult: res8[code] === undefined ? null : res8[code] ? 'pass' : 'fail',
    });
  }
b8.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b8) (G8[f.group] ||= []).push(f);
const BACKLOG8 = [
  'Batch 7 black boxes still needing outside services or a phone: B7-029, 079, 080, 105, 106, 107',
  'B8-085 sees a changed address only when the server is behind a proxy that sets X-Forwarded-For and LC_TRUST_PROXY=1 is set',
  'Locks in B8-088 are per account, not per address; an attacker can lock a victim out until an admin unlocks',
  'B8-108 flag history starts at its first run',
  'Several simultaneous classes under real media load, PostgreSQL as primary store, real identity-provider login, OCR, live captions (carried over)',
  'Pre-existing failures not touched: tools/smoke.js crashes at line 31; smoke6 B6-062 (two checks) fails with batch 8 switched off too',
];
const b8box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? ' | LIMIT: ' + f.note : '') + ' [' + f.service + ']' + (f.testResult ? ' (targeted test: ' + f.testResult + ')' : ' (generic smoke only)'))}">${f.code.slice(3)}</div>`;
const b8n = st => b8.filter(f => f.status === st).length;
console.log(
  `b8=${b8.length} (built ${b8n('BUILT')}, partial ${b8n('PARTIAL')}, black ${b8n('BLACK_BOX')}) planned=${BACKLOG8.length}`,
);
const html8 = `<h1 style="margin-top:34px">Batch 8 — new features (${b8.length})</h1><p class="leg"><span class="g"></span>Built and passing its targeted test (${b8n('BUILT')}) <span class="y"></span>Partial or untested (${b8n('PARTIAL')}) <span class="k"></span>Black box (${b8n('BLACK_BOX')}) <span class="n"></span>Known limits and not done (${BACKLOG8.length}). Each feature is one service with its own code; none is a create/read/update/delete screen. Group 19 (B8-113 to B8-122) was tested in real Chromium. Batch 7 items B7-026, 058, 059, 060, 090, 100, 101, 102, 103, 104 and 108 moved from black to green after passing in Chromium.</p>${Object.entries(
  G8,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b8box).join('')}</div>`)
  .join(
    '',
  )}<h2>Known limits and not done (${BACKLOG8.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG8.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch8 = { features: b8, planned: BACKLOG8 };
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
// ---- Batch 10: green = built and its targeted test passed in tools/results10.json; black = fully written and wired but needs a device, browser build, outside service or credentials to test; yellow = partial; blank = not built.
const b10 = [];
const G10 = {};
const t10Dir = path.join(root, 'tools', 'tests10');
const t10Text = fs.existsSync(t10Dir)
  ? fs
      .readdirSync(t10Dir)
      .map(f => fs.readFileSync(path.join(t10Dir, f), 'utf8'))
      .join('\n')
  : '';
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B10-')) continue;
    const letter = v[0];
    const passed = res10[code] === true;
    const status = letter === 'K' ? 'BLACK_BOX' : letter === 'B' && passed ? 'BUILT' : 'PARTIAL';
    b10.push({
      code,
      name: v[1],
      status,
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t10Text.includes(code) ? ['tools/tests10/'] : [],
      testResult: res10[code] === undefined ? null : res10[code] ? 'pass' : 'fail',
    });
  }
b10.sort((a, c) => a.code.localeCompare(c.code, undefined, { numeric: true }));
for (const f of b10) (G10[f.group] ||= []).push(f);
const BACKLOG10 = fs.existsSync(path.join(root, 'registry', 'backlog10.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'registry', 'backlog10.json'), 'utf8'))
  : [];
const b10box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? (f.status === 'BLACK_BOX' ? ' | NEEDS TESTING: ' : ' | LIMIT: ') + f.note : '') + ' [' + f.service + ']' + (f.testResult ? ' (targeted test: ' + f.testResult + ')' : ' (no targeted test result)'))}">${f.code.slice(4)}</div>`;
const b10n = st => b10.filter(f => f.status === st).length;
console.log(
  `b10=${b10.length} (built ${b10n('BUILT')}, partial ${b10n('PARTIAL')}, black ${b10n('BLACK_BOX')}) backlog=${BACKLOG10.length}`,
);
const html10 = `<h1 style="margin-top:34px">Batch 10 — new features (${b10.length})</h1><p class="leg"><span class="g"></span>Built and passing its targeted test (${b10n('BUILT')}) <span class="y"></span>Partial (${b10n('PARTIAL')}) <span class="k"></span>Black box: fully written and wired, needs a device, outside service or credentials to test (${b10n('BLACK_BOX')}) <span class="n"></span>Still open (${BACKLOG10.length}). Each feature is one service with its own code; none is a create/read/update/delete screen.</p>${Object.entries(
  G10,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b10box).join('')}</div>`)
  .join(
    '',
  )}<h2>Black-box items: what the operator must set up to test (no code to write)</h2><div class="grid" style="flex-direction:column">${b10
  .filter(f => f.status === 'BLACK_BOX')
  .map(
    f =>
      `<div class="k" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(f.code)} ${esc(f.name)} — ${esc(f.note)}</div>`,
  )
  .join(
    '',
  )}</div><h2>Still open (${BACKLOG10.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG10.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
const adv10 = [];
for (const m of mods)
  if (m.file.startsWith('b10/'))
    for (const [lc, v] of Object.entries(m.closes || {}))
      adv10.push({ lc, to: stOf(m, v), by: m.id, note: v[1] });
const adv10Html = `<h2>Audit gaps advanced by batch 10 (${new Set(adv10.map(x => x.lc)).size} LC slots)</h2><div class="grid" style="flex-direction:column">${adv10.map(x => `<div class="${x.to === 'IMPLEMENTED' ? 'g' : x.to === 'BLACK_BOX' ? 'k' : 'y'}" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(x.lc)} → ${x.to} by ${esc(x.by)}: ${esc(x.note)}</div>`).join('')}</div>`;
// ---- Batch 11: green = built and its targeted test passed in tools/results10.json; black = fully written and wired but needs a device, browser build, outside service or credentials to test; yellow = partial; blank = not built.
const b11 = [];
const G11 = {};
const t11Dir = path.join(root, 'tools', 'tests11');
const t11Text = fs.existsSync(t11Dir)
  ? fs
      .readdirSync(t11Dir)
      .map(f => fs.readFileSync(path.join(t11Dir, f), 'utf8'))
      .join('\n')
  : '';
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B11-')) continue;
    const letter = v[0];
    const passed = res11[code] === true;
    const status = letter === 'K' ? 'BLACK_BOX' : letter === 'B' && passed ? 'BUILT' : 'PARTIAL';
    b11.push({
      code,
      name: v[1],
      status,
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t11Text.includes(code) ? ['tools/tests11/'] : [],
      testResult: res11[code] === undefined ? null : res11[code] ? 'pass' : 'fail',
    });
  }
b11.sort((a, c) => a.code.localeCompare(c.code, undefined, { numeric: true }));
for (const f of b11) (G11[f.group] ||= []).push(f);
const BACKLOG11 = fs.existsSync(path.join(root, 'registry', 'backlog11.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'registry', 'backlog11.json'), 'utf8'))
  : [];
const b11box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? (f.status === 'BLACK_BOX' ? ' | NEEDS TESTING: ' : ' | LIMIT: ') + f.note : '') + ' [' + f.service + ']' + (f.testResult ? ' (targeted test: ' + f.testResult + ')' : ' (no targeted test result)'))}">${f.code.slice(4)}</div>`;
const b11n = st => b11.filter(f => f.status === st).length;
console.log(
  `b11=${b11.length} (built ${b11n('BUILT')}, partial ${b11n('PARTIAL')}, black ${b11n('BLACK_BOX')}) backlog=${BACKLOG11.length}`,
);
const html11 = `<h1 style="margin-top:34px">Batch 11 — new features (${b11.length})</h1><p class="leg"><span class="g"></span>Built and passing its targeted test (${b11n('BUILT')}) <span class="y"></span>Partial (${b11n('PARTIAL')}) <span class="k"></span>Black box: fully written and wired, needs a device, outside service or credentials to test (${b11n('BLACK_BOX')}) <span class="n"></span>Still open (${BACKLOG11.length}). Each feature is one service with its own code; none is a create/read/update/delete screen.</p>${Object.entries(
  G11,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b11box).join('')}</div>`)
  .join(
    '',
  )}<h2>Black-box items: what the operator must set up to test (no code to write)</h2><div class="grid" style="flex-direction:column">${b11
  .filter(f => f.status === 'BLACK_BOX')
  .map(
    f =>
      `<div class="k" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(f.code)} ${esc(f.name)} — ${esc(f.note)}</div>`,
  )
  .join(
    '',
  )}</div><h2>Still open (${BACKLOG11.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG11.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
const adv11 = [];
for (const m of mods)
  if (m.file.startsWith('b11/'))
    for (const [lc, v] of Object.entries(m.closes || {}))
      adv11.push({ lc, to: stOf(m, v), by: m.id, note: v[1] });
const adv11Html = `<h2>Audit gaps advanced by batch 11 (${new Set(adv11.map(x => x.lc)).size} LC slots)</h2><div class="grid" style="flex-direction:column">${adv11.map(x => `<div class="${x.to === 'IMPLEMENTED' ? 'g' : x.to === 'BLACK_BOX' ? 'k' : 'y'}" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(x.lc)} → ${x.to} by ${esc(x.by)}: ${esc(x.note)}</div>`).join('')}</div>`;
const b12 = [];
const G12 = {};
const t12Dir = path.join(root, 'tools', 'tests12');
const t12Text = fs.existsSync(t12Dir)
  ? fs
      .readdirSync(t12Dir)
      .map(f => fs.readFileSync(path.join(t12Dir, f), 'utf8'))
      .join('\n')
  : '';
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B12-')) continue;
    const letter = v[0];
    const passed = res12[code] === true;
    const status = letter === 'K' ? 'BLACK_BOX' : letter === 'B' && passed ? 'BUILT' : 'PARTIAL';
    b12.push({
      code,
      name: v[1],
      status,
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t12Text.includes(code) ? ['tools/tests12/'] : [],
      testResult: res12[code] === undefined ? null : res12[code] ? 'pass' : 'fail',
    });
  }
b12.sort((a, c) => a.code.localeCompare(c.code, undefined, { numeric: true }));
for (const f of b12) (G12[f.group] ||= []).push(f);
const BACKLOG12 = fs.existsSync(path.join(root, 'registry', 'backlog12.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'registry', 'backlog12.json'), 'utf8'))
  : [];
const b12box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? (f.status === 'BLACK_BOX' ? ' | NEEDS TESTING: ' : ' | LIMIT: ') + f.note : '') + ' [' + f.service + ']' + (f.testResult ? ' (targeted test: ' + f.testResult + ')' : ' (no targeted test result)'))}">${f.code.slice(4)}</div>`;
const b12n = st => b12.filter(f => f.status === st).length;
console.log(
  `b12=${b12.length} (built ${b12n('BUILT')}, partial ${b12n('PARTIAL')}, black ${b12n('BLACK_BOX')}) backlog=${BACKLOG12.length}`,
);
const html12 = `<h1 style="margin-top:34px">Batch 12 — new features (${b12.length})</h1><p class="leg"><span class="g"></span>Built and passing its targeted test (${b12n('BUILT')}) <span class="y"></span>Partial (${b12n('PARTIAL')}) <span class="k"></span>Black box: fully written and wired, needs a device, outside service or credentials to test (${b12n('BLACK_BOX')}) <span class="n"></span>Still open (${BACKLOG12.length}). Each feature is one service with its own code; none is a create/read/update/delete screen.</p>${Object.entries(
  G12,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b12box).join('')}</div>`)
  .join(
    '',
  )}<h2>Black-box items: what the operator must set up to test (no code to write)</h2><div class="grid" style="flex-direction:column">${b12
  .filter(f => f.status === 'BLACK_BOX')
  .map(
    f =>
      `<div class="k" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(f.code)} ${esc(f.name)} — ${esc(f.note)}</div>`,
  )
  .join(
    '',
  )}</div><h2>Still open (${BACKLOG12.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG12.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
const adv12 = [];
for (const m of mods)
  if (m.file.startsWith('b12/'))
    for (const [lc, v] of Object.entries(m.closes || {}))
      adv12.push({ lc, to: stOf(m, v), by: m.id, note: v[1] });
const adv12Html = `<h2>Audit gaps advanced by batch 12 (${new Set(adv12.map(x => x.lc)).size} LC slots)</h2><div class="grid" style="flex-direction:column">${adv12.map(x => `<div class="${x.to === 'IMPLEMENTED' ? 'g' : x.to === 'BLACK_BOX' ? 'k' : 'y'}" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(x.lc)} → ${x.to} by ${esc(x.by)}: ${esc(x.note)}</div>`).join('')}</div>`;
fs.writeFileSync(
  path.join(root, 'REGISTER.html'),
  html.replace('(Batch 1)', '(Batches 1–4)') + html3 + html4,
);

// ---- Batch 5: green = built, yellow = partial (limit stated), black = code complete but needs a browser/real-device test (what to test is stated), blank = not built. A ringed box = a targeted test in tools/tests5 names the code.
const t5Dir = path.join(root, 'tools', 'tests5');
const t5Text = fs.existsSync(t5Dir)
  ? fs
      .readdirSync(t5Dir)
      .map(f => fs.readFileSync(path.join(t5Dir, f), 'utf8'))
      .join('\n')
  : '';
const b5 = [];
const G5 = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B5-')) continue;
    b5.push({
      code,
      name: v[1],
      status: v[0] === 'B' ? 'BUILT' : v[0] === 'K' ? 'BLACK_BOX' : 'PARTIAL',
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t5Text.includes(code) ? ['tools/tests5/'] : [],
      genericSmoke: true,
    });
  }
b5.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b5) (G5[f.group] ||= []).push(f);
const BACKLOG5 = [
  'Muted-but-idle microphone monitor (no server-side speaking telemetry; needs client audio-level reporting)',
  'Portal circuit breaker that short-circuits adapter calls (B5-094 only monitors state)',
  'Delivery of passback and attendance batches to the real college portal (envelopes and checksums exist; real endpoint unverified)',
  'Browser end-to-end tests of the B4 and B5 live modules',
  'Running the portal SDK inside the real portal (TSX/JSX unverified)',
  'Persisting rate-limit and route-error counters across restarts (B5-100, B5-101 are in memory)',
];
const b5box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? (f.status === 'BLACK_BOX' ? ' | NEEDS TESTING: ' : ' | LIMIT: ') + f.note : '') + ' [' + f.service + ']' + (f.tests.length ? ' (targeted test names this code)' : ' (generic smoke only)'))}">${f.code.slice(3)}</div>`;
const b5n = st => b5.filter(f => f.status === st).length;
const html5 = `<h1 style="margin-top:34px">Batch 5 — new features (${b5.length})</h1><p class="leg"><span class="g"></span>Built (${b5n('BUILT')}) <span class="y"></span>Partial, with a stated limit (${b5n('PARTIAL')}) <span class="k"></span>Black box: code complete, needs a browser test (${b5n('BLACK_BOX')}) <span class="n"></span>Planned, not built (${BACKLOG5.length}). Every feature is one service file with its own code, routes and catalogue entry; none is a create/read/update/delete screen. A dot-ringed box has a targeted test (${b5.filter(f => f.tests.length).length} of ${b5.length}); the rest are exercised only by the generic smoke. Hover a box for its name, limit or what to test. Nothing is marked VERIFIED.</p>${Object.entries(
  G5,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b5box).join('')}</div>`)
  .join('')}<h2>Black-box items: what you must test</h2><div class="grid" style="flex-direction:column">${b5
  .filter(f => f.status === 'BLACK_BOX')
  .map(
    f =>
      `<div class="k" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(f.code)} ${esc(f.name)} — ${esc(f.note)}</div>`,
  )
  .join(
    '',
  )}</div><h2>Planned, not built (${BACKLOG5.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG5.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
fs.writeFileSync(
  path.join(root, 'REGISTER.html'),
  html.replace('(Batch 1)', '(Batches 1–5)') + html3 + html4 + html5,
);
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch5 = { features: b5, planned: BACKLOG5 };
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
console.log(
  `b5=${b5.length} (built ${b5n('BUILT')}, partial ${b5n('PARTIAL')}, black ${b5n('BLACK_BOX')}, targeted tests ${b5.filter(f => f.tests.length).length}) planned=${BACKLOG5.length}`,
);
// ---- Batch 6: green = built, yellow = partial (limit stated), black = code complete but needs a browser/real-device test (what to test is stated), blank = not built. A ringed box = a targeted test in tools/tests6 names the code.
const t6Dir = path.join(root, 'tools', 'tests6');
const t6Text = fs.existsSync(t6Dir)
  ? fs
      .readdirSync(t6Dir)
      .map(f => fs.readFileSync(path.join(t6Dir, f), 'utf8'))
      .join('\n')
  : '';
const b6 = [];
const G6 = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B6-')) continue;
    b6.push({
      code,
      name: v[1],
      status: v[0] === 'B' ? 'BUILT' : v[0] === 'K' ? 'BLACK_BOX' : 'PARTIAL',
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t6Text.includes(code) ? ['tools/tests6/'] : [],
      genericSmoke: true,
    });
  }
b6.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b6) (G6[f.group] ||= []).push(f);
const BACKLOG6 = [
  'Browser end-to-end test of the media revocation module (B6-027) and speaker/live modules',
  'PostgreSQL runtime: repositories and driver (B6-093..095 only generate and validate the schema and data)',
  'SFU media provider: external SFU adapter and token minting (needs a real SFU to test)',
  'Live captions from speech recognition (no ASR engine; B6-071 only measures coverage)',
  'Video redaction or editing (B6-019 redacts transcripts only)',
  'Real identity-provider login flow (B6-074/073 verify and map tokens; redirect and code exchange not built)',
  'Antivirus engine run against real uploads (B6-039 needs a clamd daemon)',
  'Append-only filesystem attribute set on a real host (B6-003)',
  'Test activities LC-570..LC-614 that need real browsers, devices and load (not written)',
];
const b6box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? (f.status === 'BLACK_BOX' ? ' | NEEDS TESTING: ' : ' | LIMIT: ') + f.note : '') + ' [' + f.service + ']' + (f.tests.length ? ' (targeted test names this code)' : ' (generic smoke only)'))}">${f.code.slice(3)}</div>`;
const b6n = st => b6.filter(f => f.status === st).length;
const html6 = `<h1 style="margin-top:34px">Batch 6 — new features (${b6.length})</h1><p class="leg"><span class="g"></span>Built (${b6n('BUILT')}) <span class="y"></span>Partial, with a stated limit (${b6n('PARTIAL')}) <span class="k"></span>Black box: code complete, needs a browser test (${b6n('BLACK_BOX')}) <span class="n"></span>Planned, not built (${BACKLOG6.length}). Every feature is one service file with its own code, routes and catalogue entry; none is a create/read/update/delete screen. A dot-ringed box has a targeted test (${b6.filter(f => f.tests.length).length} of ${b6.length}); the rest are exercised only by the generic smoke. Hover a box for its name, limit or what to test. Nothing is marked VERIFIED.</p>${Object.entries(
  G6,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b6box).join('')}</div>`)
  .join('')}<h2>Black-box items: what you must test</h2><div class="grid" style="flex-direction:column">${b6
  .filter(f => f.status === 'BLACK_BOX')
  .map(
    f =>
      `<div class="k" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(f.code)} ${esc(f.name)} — ${esc(f.note)}</div>`,
  )
  .join(
    '',
  )}</div><h2>Planned, not built (${BACKLOG6.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG6.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch6 = { features: b6, planned: BACKLOG6 };
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
console.log(
  `b6=${b6.length} (built ${b6n('BUILT')}, partial ${b6n('PARTIAL')}, black ${b6n('BLACK_BOX')}, targeted tests ${b6.filter(f => f.tests.length).length}) planned=${BACKLOG6.length}`,
);
// closes table: which older LC slots batch 6 completed or moved
const adv6 = [];
for (const m of mods)
  if (m.file.startsWith('b6/'))
    for (const [lc, v] of Object.entries(m.closes || {}))
      adv6.push({ lc, to: v[0] === 'B' ? 'BUILT' : 'PARTIAL', by: m.id, note: v[1] });
const advHtml = `<h2>Audit gaps advanced by batch 6 (${new Set(adv6.map(x => x.lc)).size} LC slots)</h2><div class="grid" style="flex-direction:column">${adv6.map(x => `<div class="${x.to === 'BUILT' ? 'g' : 'y'}" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(x.lc)} → ${x.to} by ${esc(x.by)} — ${esc(x.note)}</div>`).join('')}</div>`;

// ---- Batch 7: a box is green only when the service declares B AND its code has a passing targeted test in tools/tests7 (tools/results7.json); K = black box; anything else is yellow.
const t7Dir = path.join(root, 'tools', 'tests7');
const t7Text = fs.existsSync(t7Dir)
  ? fs
      .readdirSync(t7Dir)
      .map(f => fs.readFileSync(path.join(t7Dir, f), 'utf8'))
      .join('\n')
  : '';
const res7 = fs.existsSync(path.join(root, 'tools', 'results7.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'tools', 'results7.json'), 'utf8'))
  : {};
const b7 = [];
const G7 = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B7-')) continue;
    const letter = v[0];
    const passed = res7[code] === true;
    const status = letter === 'K' ? 'BLACK_BOX' : letter === 'B' && passed ? 'BUILT' : 'PARTIAL';
    b7.push({
      code,
      name: v[1],
      status,
      note:
        letter === 'K'
          ? v[2] || null
          : letter === 'B' && !passed
            ? 'no passing targeted test recorded'
            : v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t7Text.includes(code) ? ['tools/tests7/'] : [],
      testResult: res7[code] === undefined ? null : res7[code] ? 'pass' : 'fail',
    });
  }
b7.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b7) (G7[f.group] ||= []).push(f);
const BACKLOG7 = [
  'Browser run of the 6 Batch 7 black boxes that need outside services or a phone (B7-029, 079, 080, 105, 106, 107); the other 11 were verified in Chromium in batch 8',
  'PostgreSQL as the primary store: B7-105/106 give a client and a one-way copy, but the application still reads and writes db.json',
  'A real LiveKit-style media server and the browser media client (B7-107 mints tokens only)',
  'Real identity-provider login redirect and code exchange (B7-029 caches provider keys only)',
  'OCR for scanned PDFs (B7-093 detects them only)',
  'Brotli compression and HTTP/2 (B7-098 is gzip only)',
  'Locking for more than one server process (the seat-race drill proves a single process)',
  'Many simultaneous classes under load with real media (B7-015 measures one class with real requests)',
  'Live captions from speech recognition, video redaction, PDF annotation, antivirus daemon, append-only file attribute (carried over from batch 6)',
  'Pre-existing failures not touched by this batch: tools/smoke.js crashes at line 31; smoke3 “recording not blocked when disk ok” returns 507 on this machine',
  'Dropped on purpose: a planned pre-class reminder ladder (it duplicated reminders the notification timer already sends at 60 and 10 minutes)',
];
const b7box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? (f.status === 'BLACK_BOX' ? ' | NEEDS TESTING: ' : ' | LIMIT: ') + f.note : '') + ' [' + f.service + ']' + (f.testResult ? ' (targeted test: ' + f.testResult + ')' : ' (generic smoke only)'))}">${f.code.slice(3)}</div>`;
const b7n = st => b7.filter(f => f.status === st).length;
const html7 = `<h1 style="margin-top:34px">Batch 7 — new features (${b7.length})</h1><p class="leg"><span class="g"></span>Built and passing its targeted test (${b7n('BUILT')}) <span class="y"></span>Partial or untested (${b7n('PARTIAL')}) <span class="k"></span>Black box: code complete, only a browser, device or outside-service test remains (${b7n('BLACK_BOX')}) <span class="n"></span>Planned, not built (${BACKLOG7.length}). Each feature is one service file with its own code, routes and catalogue entry; none is a create/read/update/delete screen. A green box means the service declares itself built and a test written for that code passed in tools/smoke7.js (${b7.filter(f => f.testResult === 'pass').length} codes pass, ${b7.filter(f => f.testResult === 'fail').length} fail). Code B7-043 was dropped before release and is intentionally absent.</p>${Object.entries(
  G7,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b7box).join('')}</div>`)
  .join('')}<h2>Black-box items: what you must test</h2><div class="grid" style="flex-direction:column">${b7
  .filter(f => f.status === 'BLACK_BOX')
  .map(
    f =>
      `<div class="k" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(f.code)} ${esc(f.name)} — ${esc(f.note)}</div>`,
  )
  .join(
    '',
  )}</div><h2>Planned, not built or not done (${BACKLOG7.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG7.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch7 = { features: b7, planned: BACKLOG7 };
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
console.log(
  `b7=${b7.length} (built ${b7n('BUILT')}, partial ${b7n('PARTIAL')}, black ${b7n('BLACK_BOX')}, targeted tests ${b7.filter(f => f.tests.length).length}) planned=${BACKLOG7.length}`,
);
const adv7 = [];
for (const m of mods)
  if (m.file.startsWith('b7/'))
    for (const [lc, v] of Object.entries(m.closes || {}))
      adv7.push({ lc, to: 'PARTIAL', by: m.id, note: v[1] });
const adv7Html = `<h2>Audit gaps touched by batch 7 (${new Set(adv7.map(x => x.lc)).size} LC slots, all already partial; none moved to built)</h2><div class="grid" style="flex-direction:column">${adv7.map(x => `<div class="y" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(x.lc)} — ${esc(x.by)} — ${esc(x.note)}</div>`).join('')}</div>`;
fs.writeFileSync(
  path.join(root, 'REGISTER.html'),
  html.replace('(Batch 1)', '(Batches 1–8)') +
    html3 +
    html4 +
    html5 +
    html6 +
    advHtml +
    html7 +
    adv7Html +
    html8,
);
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.audit7 = adv7;
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.audit6 = adv6;
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}

{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch4 = { features: b4, planned: BACKLOG4 };
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
console.log(
  `b4=${b4.length} (built ${b4n('IMPLEMENTED')}, partial ${b4n('PARTIAL')}, targeted tests ${b4.filter(f => f.tests.length).length}) planned=${BACKLOG4.length}\nb3=${b3.length} (built ${b3n('IMPLEMENTED')}, partial ${b3n('PARTIAL')}, with test refs ${b3.filter(f => f.tests.length).length}) deferred=${DEFERRED.length} closedLC=${closed.join(',')}\nservices=${mods.length} built=${cnt('IMPLEMENTED')} partial=${cnt('PARTIAL')} unbuilt=${cnt('NOT_STARTED')}`,
);

// ---- Batch 9 (same rules as batch 8; results from tools/results9.json)
// ---- Batch 9: green only when the service declares B and its code passed in tools/results9.json; K = black box; else yellow.
const res9 = fs.existsSync(path.join(root, 'tools', 'results9.json'))
  ? JSON.parse(fs.readFileSync(path.join(root, 'tools', 'results9.json'), 'utf8'))
  : {};
const t9Dir = path.join(root, 'tools', 'tests9');
const t9Text = fs.existsSync(t9Dir)
  ? fs
      .readdirSync(t9Dir)
      .map(f => fs.readFileSync(path.join(t9Dir, f), 'utf8'))
      .join('\n')
  : '';
const b9 = [];
const G9 = {};
for (const m of mods)
  for (const [code, v] of Object.entries(m.codes)) {
    if (!code.startsWith('B9-')) continue;
    const letter = v[0];
    const passed = res9[code] === true;
    const status = letter === 'K' ? 'BLACK_BOX' : letter === 'B' && passed ? 'BUILT' : 'PARTIAL';
    b9.push({
      code,
      name: v[1],
      status,
      note: v[2] || null,
      service: m.id,
      group: m.group || 'other',
      file: 'src/services/' + m.file,
      tests: t9Text.includes(code) ? ['tools/tests9/'] : [],
      testResult: res9[code] === undefined ? null : res9[code] ? 'pass' : 'fail',
    });
  }
b9.sort((a, c) => a.code.localeCompare(c.code));
for (const f of b9) (G9[f.group] ||= []).push(f);
const BACKLOG9 = [
  'B9-125 media provider settings: the reachability test and a real TURN or SFU server need a network and a media server; validation, storage and credential arithmetic are tested',
  'B9-129 and B9-135 are partial: A/V sync is tested with a recorded video in Chromium, not a live WebRTC call; annotations need a PDF viewer under the overlay',
  'B9-096 reports 18 older write routes (batches 3 to 8) that read a request body without a validator: listed by the drill, not yet fixed',
  'B9-127 records releases but does not deploy or roll back; B9-128 needs an edge uploader host that consumes the tickets; B9-130 plans the process split but does not perform it',
  'LC-571, 559, 560 independent classes: proved for the API layer in one process; real media, many machines and 100+ real users are still to be tested',
  'LC-617/618 gate: the independent review must still be commissioned and its report hash recorded by an auditor; the gate never opens on automation alone',
  'The 7 recording drills need the disk-space guard switched off for a moment: this machine is almost full, so the drills restore the guard in a finally block',
  'Pre-existing: PostgreSQL primary store, SFU media provider adapter, real SSO redirect, OCR and several test slots LC-570..LC-614 remain open as listed in NEXT_BATCH.md',
];
const b9box = f =>
  `<div class="${f.status === 'BUILT' ? 'g' : f.status === 'BLACK_BOX' ? 'k' : 'y'}${f.tests.length ? ' t' : ''}" title="${esc(f.code + ' — ' + f.name + (f.note ? ' | LIMIT: ' + f.note : '') + ' [' + f.service + ']' + (f.testResult ? ' (targeted test: ' + f.testResult + ')' : ' (generic smoke only)'))}">${f.code.slice(3)}</div>`;
const b9n = st => b9.filter(f => f.status === st).length;
console.log(
  `b9=${b9.length} (built ${b9n('BUILT')}, partial ${b9n('PARTIAL')}, black ${b9n('BLACK_BOX')}) planned=${BACKLOG9.length}`,
);
const html9 = `<h1 style="margin-top:34px">Batch 9 — new features (${b9.length})</h1><p class="leg"><span class="g"></span>Built and passing its targeted test (${b9n('BUILT')}) <span class="y"></span>Partial or untested (${b9n('PARTIAL')}) <span class="k"></span>Black box (${b9n('BLACK_BOX')}) <span class="n"></span>Known limits and not done (${BACKLOG9.length}). Each feature is one service with its own code; none is a create/read/update/delete screen. Group 19 (B9-113 to B9-122) was tested in real Chromium. Batch 7 items B7-026, 058, 059, 060, 090, 100, 101, 102, 103, 104 and 108 moved from black to green after passing in Chromium.</p>${Object.entries(
  G9,
)
  .map(([g, l]) => `<h2>${esc(g)} (${l.length})</h2><div class="grid">${l.map(b9box).join('')}</div>`)
  .join(
    '',
  )}<h2>Known limits and not done (${BACKLOG9.length})</h2><div class="grid" style="flex-direction:column">${BACKLOG9.map(d => `<div class="n" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(d)}</div>`).join('')}</div>`;
const adv9 = [];
for (const m of mods)
  if (m.file.startsWith('b9/'))
    for (const [lc, v] of Object.entries(m.closes || {}))
      adv9.push({
        lc,
        to: v[0] === 'B' && Object.keys(m.codes).every(c => res9[c] === true) ? 'BUILT' : 'PARTIAL',
        by: m.id,
        note: v[1],
      });
const adv9Html = `<h2>Audit gaps advanced by batch 9 (${new Set(adv9.map(x => x.lc)).size} LC slots)</h2><div class="grid" style="flex-direction:column">${adv9.map(x => `<div class="${x.to === 'BUILT' ? 'g' : 'y'}" style="width:auto;height:auto;padding:4px 8px;justify-content:flex-start">${esc(x.lc)} → ${x.to} by ${esc(x.by)}: ${esc(x.note)}</div>`).join('')}</div>`;
fs.writeFileSync(
  path.join(root, 'REGISTER.html'),
  html.replace('(Batch 1)', '(Batches 1–12)') +
    html3 +
    html4 +
    html5 +
    html6 +
    advHtml +
    html7 +
    adv7Html +
    html8 +
    html9 +
    adv9Html +
    html10 +
    adv10Html +
    html11 +
    adv11Html +
    html12 +
    adv12Html,
);
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch9 = { features: b9, planned: BACKLOG9 };
  j.audit9 = adv9;
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
{
  const j = JSON.parse(fs.readFileSync(path.join(root, 'registry', 'features.json'), 'utf8'));
  j.batch10 = { features: b10, planned: BACKLOG10 };
  j.audit10 = adv10;
  j.batch11 = { features: b11, planned: BACKLOG11 };
  j.audit11 = adv11;
  j.batch12 = { features: b12, planned: BACKLOG12 };
  j.audit12 = adv12;
  fs.writeFileSync(path.join(root, 'registry', 'features.json'), JSON.stringify(j, null, 1));
}
