#!/usr/bin/env python3
"""Builds the feature register from FACTS: catalogue + service files + real test run + overrides.json.
GREEN  = dedicated service exists AND >=1 test named for its code passed AND none failed (or an 'overrides.built' entry whose file exists)
YELLOW = partial: service lists the code under `covers`, a service exists without a passing test, or an 'overrides.partial' entry
BLACK  = code is complete and has passing tests against what could be run here (mock servers, real sockets, real storage), but it talks to an external system (the host LMS, gradebook, identity provider ...) that was not available, so it still needs verifying against the real system
BLANK  = not built
GREEN means 'domain logic built + unit-tested'. It does NOT mean integrated with, or verified against, the main LMS repository."""
import re, json, subprocess, pathlib, csv, html, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
cat = []; ns_title = {}; cur = None; n = {}
for line in (ROOT/'registry/catalogue.txt').read_text().splitlines():
    if line.startswith('## '): cur, title = line[3:].split('|'); ns_title[cur] = title; n[cur] = 0
    elif line.strip(): n[cur] += 1; cat.append((f'POE-{cur}-{n[cur]:03d}', cur, line.strip()))
codes = {c for c,_,_ in cat}
# services
svc = {}; covers = {}
for f in sorted((ROOT/'src/backend/services').rglob('POE-*.ts')):
    s = f.read_text(); m = re.search(r"code:\s*'(POE-[A-Z]+-\d{3})'", s); roles = re.search(r"roles:\s*(\[[^\]]*\]|'any')", s)
    if not m: continue
    c = m.group(1); svc[c] = (str(f.relative_to(ROOT)), roles.group(1) if roles else '')
    cv = re.search(r"covers:\s*\[([^\]]*)\]", s)
    if cv:
        for x in re.findall(r"POE-[A-Z]+-\d{3}", cv.group(1)): covers.setdefault(x, []).append(c)
for c in list(svc) + [x for v in covers.values() for x in v] + list(covers):
    if c not in codes: sys.exit(f'unknown feature code in code base: {c}')
# tests (real run)
CHECK = '--check' in sys.argv
if CHECK: out = (ROOT/'registry/test-results.txt').read_text()  # --check re-derives the register from the stored run without running the tests or writing anything
else:
    r = subprocess.run('tsx --test --test-concurrency=2 tests/*.test.ts tests/b5/*.test.ts tests/b6/*.test.ts tests/b7/*.test.ts', shell=True, cwd=ROOT, capture_output=True, text=True)
    out = r.stdout + r.stderr; (ROOT/'registry/test-results.txt').write_text(out)
passed, failed = {}, {}
for m in re.finditer(r'^(not )?ok \d+ - (POE-[A-Z]+-\d{3})((?:[/,]\d{3})*):', out, re.M):
    codes_ = [m.group(2)] + [m.group(2)[:-3] + x for x in re.findall(r'[/,](\d{3})', m.group(3))]
    for c_ in codes_: (failed if m.group(1) else passed).setdefault(c_, 0); (failed if m.group(1) else passed)[c_] += 1
summ = {k: int(v) for k, v in re.findall(r'^# (tests|pass|fail|skipped) (\d+)', out, re.M)}
# UI
ui = {}
for f in (ROOT/'src/frontend').rglob('*.tsx'):
    for c in set(re.findall(r"POE-[A-Z]+-\d{3}", f.read_text())):
        if c in codes: ui.setdefault(c, set()).add(f.stem)
b1 = set((ROOT/'registry/batch1-codes.txt').read_text().split())
b2 = set((ROOT/'registry/batch2-codes.txt').read_text().split())
b3 = set((ROOT/'registry/batch3-codes.txt').read_text().split())
b5 = set((ROOT/'registry/batch5-codes.txt').read_text().split())
b6 = set((ROOT/'registry/batch6-codes.txt').read_text().split())
ov = json.loads((ROOT/'registry/overrides.json').read_text())
rows = []
for code, ns, name in cat:
    status, note = 'UNBUILT', ''
    if code in svc:
        if code in ov.get('black', {}) and code not in failed and code in passed: status, note = 'BLACK', f'{ov["black"][code]} ({passed[code]} passing test(s) against mocks)'
        elif code in passed and code not in failed: status, note = 'BUILT', f'service + {passed[code]} passing test(s)'
        else: status, note = 'PARTIAL', 'service exists but no passing test'
    elif code in ov['built'] and (ROOT/ov['built'][code]['file']).exists(): status, note = 'BUILT', ov['built'][code]['reason']
    elif code in ov['partial']: status, note = 'PARTIAL', ov['partial'][code]
    elif code in covers: status, note = 'PARTIAL', 'partially covered by ' + ', '.join(sorted(set(covers[code])))
    rows.append(dict(code=code, ns=ns, name=name, status=status, service=svc.get(code, ('',''))[0], roles=svc.get(code, ('',''))[1].replace("'", ''), batch=(('6' if code in b6 else '5' if code in b5 else '1' if code in b1 else '2' if code in b2 else '3' if code in b3 else '4') if code in svc else ''), tests=passed.get(code, 0), ui=', '.join(sorted(ui.get(code, []))), note=note))
cnt = {s: sum(1 for x in rows if x['status'] == s) for s in ('BUILT', 'BLACK', 'PARTIAL', 'UNBUILT')}
if CHECK:
    old = {l[0]: (l[4], l[7]) for l in list(csv.reader(open(ROOT/'registry/feature-register.csv', encoding='utf-8')))[1:]}
    diff = [f"{x['code']}: register says {old.get(x['code'])}, code and test output say {(x['status'], str(x['tests']))}" for x in rows if old.get(x['code']) != (x['status'], str(x['tests']))]
    print('\n'.join(diff) or f'register matches the code and the test output ({cnt})'); sys.exit(1 if diff else 0)
json.dump(dict(counts=cnt, tests=summ, total=len(rows), services=len(svc), batch1_services=len([1 for x in rows if x['batch']=='1']), batch2_services=len([1 for x in rows if x['batch']=='2']), batch3_services=len([1 for x in rows if x['batch']=='3']), batch4_services=len([1 for x in rows if x['batch']=='4']), batch5_services=len([1 for x in rows if x['batch']=='5']), batch6_services=len([1 for x in rows if x['batch']=='6'])), open(ROOT/'registry/summary.json', 'w'), indent=1)
box = {'BUILT': '🟩', 'BLACK': '⬛', 'PARTIAL': '🟨', 'UNBUILT': '⬜'}
with open(ROOT/'registry/feature-register.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['Code', 'Namespace', 'Feature', 'Box', 'Status', 'Service file', 'Allowed roles', 'Passing tests', 'UI components', 'Note', 'Batch'])
    for x in rows: w.writerow([x['code'], x['ns'], x['name'], box[x['status']], x['status'], x['service'], x['roles'], x['tests'], x['ui'], x['note'], x['batch']])
# HTML
col = {'BUILT': '#2e9e4f', 'BLACK': '#111111', 'PARTIAL': '#f0c929', 'UNBUILT': '#ffffff'}
h = ['<!doctype html><meta charset="utf-8"><title>PoE Feature Register - cumulative through Batch 6</title><style>body{font:14px system-ui;margin:1.5rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:3px 6px;text-align:left;vertical-align:top}.b{display:inline-block;width:16px;height:16px;border:1px solid #333}th{position:sticky;top:0;background:#eee}h2{margin-top:1.5rem}</style>',
     f'<h1>MAU Business College PoE subsystem - Feature Register (cumulative through Batch 6)</h1><p><span class=b style="background:{col["BUILT"]}"></span> BUILT: {cnt["BUILT"]} &nbsp; <span class=b style="background:{col["BLACK"]}"></span> BLACK (fully coded, needs verifying against the real external system): {cnt["BLACK"]} &nbsp; <span class=b style="background:{col["PARTIAL"]}"></span> PARTIAL: {cnt["PARTIAL"]} &nbsp; <span class=b></span> UNBUILT: {cnt["UNBUILT"]} &nbsp; of {len(rows)} features. Tests: {summ.get("pass")}/{summ.get("tests")} passing, {summ.get("fail")} failing, {summ.get("skipped")} skipped.</p><p><b>BUILT</b> = dedicated service + passing unit test. It does <b>not</b> mean integrated with or verified against the main LMS repository (not supplied). PARTIAL = see note. <b>BLACK</b> = the code is complete and tested against mock servers and real sockets here, but the external system it talks to (host LMS, gradebook, identity provider, file store, notification and audit services) was not available, so only that verification remains.</p>']
for ns in ns_title:
    rs = [x for x in rows if x['ns'] == ns]; b = sum(1 for x in rs if x['status'] == 'BUILT'); k_ = sum(1 for x in rs if x['status'] == 'BLACK'); p = sum(1 for x in rs if x['status'] == 'PARTIAL')
    h.append(f'<h2>{ns} - {html.escape(ns_title[ns])} ({b} built, {k_} black, {p} partial, {len(rs)} total)</h2><table><tr><th></th><th>Code</th><th>Feature</th><th>Service</th><th>Tests</th><th>UI</th><th>Note</th></tr>')
    for x in rs: h.append(f'<tr><td><span class=b style="background:{col[x["status"]]}" title="{x["status"]}"></span></td><td>{x["code"]}</td><td>{html.escape(x["name"])}</td><td>{x["service"].split("/")[-1]}{(" (B"+x["batch"]+")") if x["batch"] else ""}</td><td>{x["tests"] or ""}</td><td>{x["ui"]}</td><td>{html.escape(x["note"])}</td></tr>')
    h.append('</table>')
(ROOT/'registry/feature-register.html').write_text('\n'.join(h))
# XLSX with formulas
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment
wb = Workbook(); ws = wb.active; ws.title = 'Register'
hdr = ['Code', 'Namespace', 'Feature', 'Box', 'Status', 'Service file', 'Allowed roles', 'Passing tests', 'UI components', 'Note', 'Batch']; ws.append(hdr)
fill = {'BUILT': PatternFill('solid', fgColor='2E9E4F'), 'BLACK': PatternFill('solid', fgColor='111111'), 'PARTIAL': PatternFill('solid', fgColor='F0C929'), 'UNBUILT': None}
for i, x in enumerate(rows, start=2):
    ws.append([x['code'], x['ns'], x['name'], '', x['status'], x['service'], x['roles'], x['tests'], x['ui'], x['note'], x['batch']])
    if fill[x['status']]: ws.cell(i, 4).fill = fill[x['status']]
    ws.cell(i, 4).border = __import__('openpyxl').styles.Border(*(__import__('openpyxl').styles.Side(style='thin'),)*4)
for c in ws[1]: c.font = Font(bold=True)
for col_, w_ in zip('ABCDEFGHIJK', [16, 11, 70, 6, 10, 42, 30, 8, 28, 60, 7]): ws.column_dimensions[col_].width = w_
ws.freeze_panes = 'A2'; ws.auto_filter.ref = f'A1:K{len(rows)+1}'
sm = wb.create_sheet('Summary', 0); last = len(rows) + 1
sm.append(['MAU Business College PoE subsystem - feature register (cumulative through Batch 6)']); sm['A1'].font = Font(bold=True, size=14)
sm.append(['Legend: green box = BUILT (dedicated service + passing test); black = BLACK (fully coded and tested against mocks; only verification against the real external system remains); yellow = PARTIAL; blank = UNBUILT. BUILT does not mean integrated with the main repo.'])
sm.append([]); sm.append(['Status', 'Count', 'Share'])
for k in ('BUILT', 'BLACK', 'PARTIAL', 'UNBUILT'): r_ = sm.max_row + 1; sm.append([k, f'=COUNTIF(Register!$E$2:$E${last},A{r_})', f'=B{r_}/$B$9'])
sm.append(['Total', '=SUM(B5:B8)', '']); 
sm['A5'].fill = fill['BUILT']; sm['A6'].fill = fill['BLACK']; sm['A6'].font = Font(color='FFFFFF', bold=True); sm['A7'].fill = fill['PARTIAL']
sm.append([]); sm.append(['Namespace', 'Title', 'Total', 'Built', 'Black', 'Partial', 'Unbuilt'])
for ns in ns_title:
    r_ = sm.max_row + 1
    sm.append([ns, ns_title[ns], f'=COUNTIF(Register!$B$2:$B${last},A{r_})'] + [f'=COUNTIFS(Register!$B$2:$B${last},A{r_},Register!$E$2:$E${last},"{st}")' for st in ('BUILT', 'BLACK', 'PARTIAL', 'UNBUILT')])
sm.append([]); sm.append(['Test run', f'{summ.get("pass")} passed / {summ.get("tests")} total, {summ.get("fail")} failed, {summ.get("skipped")} skipped'])
sm.append([]); sm.append(['Service-backed features by batch', 'Batch', 'Built (service + passing test)'])
for b_ in ('1', '2', '3', '4', '5', '6'): sm.append(['', b_, f'=COUNTIFS(Register!$K$2:$K${last},B{sm.max_row+1},Register!$E$2:$E${last},"BUILT")'])
for col_, w_ in zip('ABCDEFG', [26, 60, 10, 10, 10, 10, 10]): sm.column_dimensions[col_].width = w_
for rr in range(5, 10): sm[f'C{rr}'].number_format = '0.0%'
wb.save(ROOT/'registry/feature-register.xlsx')
print(cnt, summ, 'services', len(svc))
