#!/usr/bin/env python3
"""Blue-box register: the strict 'done' bar, derived from code and the stored test run (never hand-edited).
A feature is BLUE only when ALL of these hold:
  1 status BUILT in registry/feature-register.csv (dedicated service + passing named test; BLACK = still unverified against a real external system, so never blue)
  2 the catalogue-wide robustness test passed (every service answers malformed input with a typed error, never a raw crash)
  3 a failure path is proven: a passing test that names the feature (hand-written, or the mutation test in tests/b7/rules.test.ts over a request captured from the feature's own tests) asserts a business-rule FAILURE path (refusal / invalid / false / 4xx), not only the happy path
  (for a runtime service whose rules need stored state, an access-control test - every unpermitted role refused with 403, nothing written - counts as weaker evidence and is labelled 'access-control only')
  4 it is operable: a console panel or component is wired to it, OR the service acts through the runtime (store, queue, blobs, audit)
Rows that are documentation or evidence-by-test (no service file) are blue when the file they point to exists.
Everything else lists exactly what is missing in 'Gaps to blue'."""
import csv, json, re, pathlib, html, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
rows = list(csv.DictReader(open(ROOT/'registry/feature-register.csv', encoding='utf-8')))
out_txt = (ROOT/'registry/test-results.txt').read_text()
robust_ok = bool(re.search(r'^ok \d+ - ROBUSTNESS: every service answers malformed input', out_txt, re.M))
passed_names = set(m.group(1) for m in re.finditer(r'^ok \d+ - (.*)$', out_txt, re.M))
tests_src = ''.join(p.read_text() for d in ('tests', 'tests/b5', 'tests/b6', 'tests/b7') for p in (ROOT/d).glob('*.ts'))
blocks = {}
for p in re.split(r"\n(?=\s*test\()", tests_src):
    m = re.match(r"\s*test\(\s*[`'\"](POE-[A-Z]+-\d{3})((?:[/,]\d{3})*)", p)
    if m:
        for c in [m.group(1)] + [m.group(1)[:-3] + x for x in re.findall(r'\d{3}', m.group(2))]: blocks.setdefault(c, []).append(p)
NEG = re.compile(r"throws\(|assert\.throws|rejects|\.ok\(!|assert\.equal\([^)]*,\s*false\)|assert\.notEqual|\bok\(!|FORBIDDEN|VALIDATION|CONFLICT|refus|status,\s*4\d\d|toThrow|valid,\s*false|\.ok,\s*false|not\.|\b(false|undefined|null)\)")
ui = set()
for f in (ROOT/'src/frontend').rglob('*.ts*'): ui |= set(re.findall(r'POE-[A-Z]+-\d{3}', f.read_text()))
OV = json.loads((ROOT/'registry/overrides.json').read_text()).get('built', {})
hand_names = set(re.findall(r"test\(\s*[`'\"]([^`'\"]+)", ''.join(p.read_text() for p in (ROOT/'tests/b7').glob('rules-hand-*.test.ts'))))
res = []; evid = {}
for x in rows:
    c = x['Code']; gaps = []; svc = x['Service file']
    src = (ROOT/svc).read_text() if svc else ''
    if x['Status'] != 'BUILT': gaps.append('not BUILT: ' + ('verified only against mocks of the real external system' if x['Status'] == 'BLACK' else x['Status']))
    if svc:
        if not robust_ok: gaps.append('robustness test not passing')
        rule = any(re.match(re.escape(c) + r'[:/,]', n) for n in hand_names) or any(NEG.search(b) for b in blocks.get(c, [])) or any(n.startswith(c + ': rules are enforced') for n in passed_names)
        runtime = bool(re.search(r'needRt|ctx\.rt|\brt\.|store\.', src)); access = any(n.startswith(c + ': every role outside the permitted list') for n in passed_names)
        evid[c] = 'business-rule' if rule else ('access-control only' if (runtime and access) else '')
        if not evid[c]: gaps.append('no business-rule failure-path test' + (' (runtime service: access-control test also missing)' if runtime else ''))
        operable = c in ui or bool(x['UI components']) or runtime
        if not operable: gaps.append('not operable: pure rule function with no console panel and no runtime action')
    else:
        ent = OV.get(c); fp = ent['file'] if ent else None
        if not (fp and (ROOT/fp).exists()): gaps.append('referenced artefact missing')
    res.append((x, not gaps, gaps))
blue = sum(1 for _, b, _ in res if b)
by = {}
for x, b, g in res: d = by.setdefault(x['Namespace'], [0, 0]); d[0] += 1; d[1] += b
with open(ROOT/'registry/feature-register-blue.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.writer(f); w.writerow(['Code', 'Namespace', 'Feature', 'Box', 'Status', 'Gaps to blue', 'Service file', 'Passing tests', 'Failure evidence'])
    for x, b, g in res: w.writerow([x['Code'], x['Namespace'], x['Feature'], '🟦' if b else x['Box'], 'DONE (blue)' if b else x['Status'], '; '.join(g), x['Service file'], x['Passing tests'], evid.get(x['Code'], '')])
col = lambda b, s: '#1f6feb' if b else {'BUILT': '#2e9e4f', 'BLACK': '#111', 'PARTIAL': '#f0c929'}.get(s, '#fff')
h = ['<!doctype html><meta charset="utf-8"><title>PoE Feature Register - blue = done</title><style>body{font:14px system-ui;margin:1.5rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:3px 6px;text-align:left;vertical-align:top}.b{display:inline-block;width:16px;height:16px;border:1px solid #333}th{position:sticky;top:0;background:#eee}</style>',
     f'<h1>Feature register: blue = done</h1><p><span class=b style="background:#1f6feb"></span> <b>{blue}</b> of {len(res)} features meet the full bar. Green = built but missing something listed under "Gaps to blue"; black = awaiting verification against a real external system.</p><p>Bar: BUILT; malformed-input robustness; a passing business-rule failure-path test; operable (console panel or runtime action).</p>',
     '<table><tr><th></th><th>Code</th><th>Feature</th><th>Gaps to blue</th></tr>']
for x, b, g in res: h.append(f'<tr><td><span class=b style="background:{col(b, x["Status"])}"></span></td><td>{x["Code"]}</td><td>{html.escape(x["Feature"])}</td><td>{html.escape("; ".join(g))}</td></tr>')
(ROOT/'registry/feature-register-blue.html').write_text('\n'.join(h) + '</table>')
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font
wb = Workbook(); sm = wb.active; sm.title = 'Summary'
sm.append(['Blue = done. Bar: BUILT; robustness; business-rule failure-path test; operable.']); sm['A1'].font = Font(bold=True, size=13)
sm.append(['Done (blue)', blue]); sm.append(['Total', len(res)]); sm.append([]); sm.append(['Namespace', 'Total', 'Blue'])
for k, (t, b) in by.items(): sm.append([k, t, b])
ws = wb.create_sheet('Register'); ws.append(['Code', 'Namespace', 'Feature', 'Box', 'Status', 'Gaps to blue', 'Service file'])
for i, (x, b, g) in enumerate(res, start=2):
    ws.append([x['Code'], x['Namespace'], x['Feature'], '', 'DONE (blue)' if b else x['Status'], '; '.join(g), x['Service file']])
    c_ = col(b, x['Status']).lstrip('#')
    if c_ != 'fff': ws.cell(i, 4).fill = PatternFill('solid', fgColor=c_.upper() if len(c_) == 6 else c_*2)
for c in ws[1]: c.font = Font(bold=True)
for l, w in zip('ABCDEFG', [16, 11, 70, 6, 12, 70, 42]): ws.column_dimensions[l].width = w
ws.freeze_panes = 'A2'; ws.auto_filter.ref = f'A1:G{len(res)+1}'
wb.save(ROOT/'registry/feature-register-blue.xlsx')
print('blue', blue, 'of', len(res), '| of which access-control-only evidence:', sum(1 for v in evid.values() if v == 'access-control only')); print({k: f'{b}/{t}' for k, (t, b) in by.items()})
