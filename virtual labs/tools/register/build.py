#!/usr/bin/env python3
"""Builds the batch-2 register: integration/INT_BATCH2_REGISTER.json, the new entries in integration/INT_FEATURE_REGISTER.json,
and documentation/integration/BATCH2_REGISTER.xlsx (green = built and tested, yellow = partly built or partly proven, black = fully built but
cannot be tested here, blank = not built). Run: python3 tools/register/build.py"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from batch2_data import E
from prd_status import rows as PRD, D, P, B, N, X, V
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

FINDINGS = [
 ('Load test','300 simultaneous sign-ins failed 84% of the time (HTTP 503): the back of the pile outlived the 10-second upstream timeout, and each timeout also marked VBL unhealthy for everyone.','Fixed: sign-in admission queue (INT-209). Now 0% errors; the last of 300 waits about 15 s because VBL hashes passwords at about 19/s.'),
 ('Load test','VBL refuses more than 20 sign-ins a minute from one address (VBL_LOGIN_IP_RATE). A campus behind one NAT address would hit this at lecture start.','Documented in the load results and capacity plan; VBL_LOGIN_IP_RATE is a VBL environment variable the launcher already passes through. No original file edited.'),
 ('Accessibility audit','No visible focus ring on <select>; unstyled links and the skip link unreadable in dark mode; admin console had no h1; language select under 44 px; the admin console scrolled sideways at 360 px.','All fixed in platform.css / admin.html and now enforced by tests in light and dark mode.'),
 ('systemd-analyze','StartLimitIntervalSec and StartLimitBurst were in the [Service] section, where systemd ignores them.','Fixed in the unit generator; verified clean.'),
 ('Mutation testing','Three security rules could be removed without any test failing: the assessor-role rule (a test passed for the wrong reason), dashboard own-record scoping for staff, and the per-row hash check of an already-tampered audit log.','Tests added; all 30 mutations now killed.'),
 ('My own test','A test I wrote appended text to the real vbl/backend/vbl/gateway.py through a symlink. The preservation gate caught it immediately.','File restored byte-for-byte from the uploaded archive and verified; the test now copies instead of linking, and a guard test asserts the originals are untouched after the file runs.'),
 ('OIDC','The rate guard on JWKS refresh also blocked a legitimate key rollover that happened within 30 s of an earlier fetch.','Fixed: the guard now limits FORCED refreshes only; repeated unknown key ids still cannot flood the provider.'),
 ('Session revocation','Putting the revoked-token check first changed a suspended account\'s answer from 403 to 401 and broke an existing test.','Moved after the account-state check; existing behaviour preserved, revocation still immediate.'),
 ('Backup tool','Checking the audit chain by opening the backed-up database ran the schema on it and modified the very file being hashed.','The chain is now verified on a scratch copy.'),
 ('Tooling','Node swallowed a --env-file flag meant for my script.','Flag renamed --envfile.'),
 ('Test environment','Batch 1 browser tests were silently skipped here because Playwright was looked up in the wrong place; a Chromium was available all along.','Lookup widened (test files only). The browser suites now run, and VBL\'s own --browser suite also ran in the integrated tree.'),
 ('Documentation','62 of 100 MAU_ settings were not in .env.example or any document.','Generated environment reference; the docs check now fails if a setting is undescribed or the reference is stale.'),
 ('Router fuzz','A bearer token on any request makes the gateway ask VBL who it is; with VBL down it answers 503. This is correct, but the first version of the fuzz assertion called it a failure.','Assertion corrected; no request produced a 500 in 1,500 random requests.'),
]
NOT_EXECUTED = [
 ('Docker Compose build and run; nginx -t, TLS, HTTPS redirect, WebSocket through TLS','No Docker daemon or nginx in the build environment.','PRD-VER-05, PRD-VER-06','Run docker compose up and nginx -t on the real host.'),
 ('Production-mode run on a real host, systemd install and reboot survival','No real host or running systemd.','PRD-VER-07, PRD-OPS-06','Install deployment/systemd units and reboot.'),
 ('24-hour soak','A session cannot run 24 hours; a 3-minute soak was run.','PRD-PRF-05','node tools/load/soak.mjs --minutes 1440 on the target.'),
 ('Load on the target host at the real user count','Only the build machine was available.','PRD-PRF-01, PRD-OPS-09','node tools/load/run-local.mjs --signins N on the target; then capacity.mjs.'),
 ('CI pipelines running on GitHub or GitLab','No CI service.','PRD-QLT-01','Push; the pipelines reference only real commands (checked).'),
 ('Prometheus loading the rules, firing and notifying; Grafana importing the dashboard','No Prometheus/Grafana/Alertmanager.','PRD-OPS-02','Load deployment/monitoring/ on the monitoring host.'),
 ('A real OIDC identity provider','None reachable; the in-repo provider was used.','PRD-PRT-03','Point MAU_OIDC_* at the portal IdP.'),
 ('The real main portal','It does not exist yet; the simulator stands in.','PRD-PRT-*','Use tools/contract-kit and the merge kit when it does.'),
 ('Real SMTP delivery, portal sync target, roster drop folder for the VBL workers','No SMTP server, portal or roster source.','PRD-OPS-11','Set SMTP_HOST, PORTAL_WEBHOOK_URL, VBL_SIS_DROP_DIR.'),
 ('Screen-reader testing and a manual WCAG 2.2 AA review','Needs a person with assistive technology.','PRD-UXA-01','NVDA/VoiceOver pass using the audit checklist.'),
 ('Kiswahili translation review','Needs a native speaker.','PRD-UXA-05','Have i18n.js reviewed.'),
 ('External penetration test','Needs a third party.','PRD-SEC-12','Hand over documentation/security/PENTEST_CHECKLIST.md.'),
 ('Whole-host disaster-recovery drill by the people who will do it','Needs real infrastructure and people.','PRD-OPS-05','Follow documentation/operations/DISASTER_RECOVERY.md and time it.'),
 ('VBL and VTL own-store durability under kill -9','Demo VBL keeps data in memory; VTL store is theirs.','PRD-VER-08','Repeat tests/integration/batch2-resilience.test.mjs with VBL on a file database.'),
 ('Vulnerability-database lookup of the SBOM','No internet.','PRD-SEC-06','Feed documentation/security/SBOM.cdx.json to an advisory scanner.'),
 ('Calendar-app import of the .ics feed; Firefox and Safari','Only Chromium available.','INT-152, INT-206','Import into Google/Outlook/Apple; run the browser suite in other engines.'),
]

def code_num(c): return int(c.split('-')[1])
def write_json():
    reg_path = os.path.join(ROOT, 'integration', 'INT_FEATURE_REGISTER.json'); reg = json.load(open(reg_path))
    reg = [r for r in reg if code_num(r['code']) < 149]
    for e in E:
        item = {'code': e['code'], 'name': e['name'], 'location': '; '.join(e['files']), 'requirements': e['prd'], 'tests': e['tests'], 'status': e['status'], 'description': e['does']}
        if e['evidence']: item['evidence'] = e['evidence']
        if e['unproven']: item['not_proven'] = e['unproven']
        if e['status'] == 'black': item['black'] = e['black']
        reg.append(item)
    json.dump(reg, open(reg_path, 'w'), indent=2); open(reg_path, 'a').write('\n')
    json.dump({'batch': 2, 'codes': [e['code'] for e in E], 'colour_key': {'green': 'built and tested here', 'yellow': 'partly built or partly proven (gap named)', 'black': 'fully built but cannot be tested here (reason given)', 'blank': 'not built'}, 'features': E, 'prd_items': [dict(zip(['code', 'item', 'status', 'int', 'note'], r)) for r in PRD], 'findings': FINDINGS, 'not_executed': NOT_EXECUTED}, open(os.path.join(ROOT, 'integration', 'INT_BATCH2_REGISTER.json'), 'w'), indent=2)

FONT = 'Arial'
def build_xlsx(path):
    wb = Workbook(); thin = Side(style='thin', color='BFBFBF'); border = Border(left=thin, right=thin, top=thin, bottom=thin)
    fills = {'GREEN': PatternFill('solid', fgColor='C6EFCE'), 'YELLOW': PatternFill('solid', fgColor='FFEB9C'), 'BLACK': PatternFill('solid', fgColor='000000')}
    hdr = PatternFill('solid', fgColor='1F3864'); hfont = Font(name=FONT, bold=True, color='FFFFFF', size=10); base = Font(name=FONT, size=10); wrap = Alignment(wrap_text=True, vertical='top')
    def sheet(ws, headers, rows, widths, status_col=None):
        ws.append(headers)
        for c in ws[1]: c.fill = hdr; c.font = hfont; c.alignment = Alignment(wrap_text=True, vertical='center'); c.border = border
        for r in rows: ws.append(r)
        for row in ws.iter_rows(min_row=2):
            for c in row: c.font = base; c.alignment = wrap; c.border = border
        for i, w in enumerate(widths, 1): ws.column_dimensions[get_column_letter(i)].width = w
        ws.freeze_panes = 'C2'; ws.auto_filter.ref = ws.dimensions
        if status_col:
            for r in range(2, ws.max_row + 1):
                c = ws.cell(r, status_col); v = str(c.value)
                key = 'GREEN' if v.startswith('Done') or v == 'GREEN' else 'YELLOW' if v.startswith(('Partly', 'YELLOW')) else 'BLACK' if v.startswith(('Black', 'BLACK')) else None
                if key: c.fill = fills[key]; c.font = Font(name=FONT, size=10, bold=True, color='FFFFFF' if key == 'BLACK' else '000000')
                if key and status_col == 5: ws.cell(r, 1).fill = fills[key]; ws.cell(r, 1).font = Font(name=FONT, size=10, bold=True, color='FFFFFF' if key == 'BLACK' else '000000')
    # Register
    ws = wb.active; ws.title = 'Register'
    sheet(ws, ['Code', 'Feature', 'What it does', 'Production-readiness item(s)', 'Status', 'Where (files)', 'Proven by (tests)', 'Other evidence', 'Not proven / limits', 'Why black'],
          [[e['code'], e['name'], e['does'], ', '.join(e['prd']), e['status'].upper(), '\n'.join(e['files']), '\n'.join(sorted(set(e['tests']))), '\n'.join(e['evidence']), e['unproven'], e['black']] for e in E], [10, 30, 55, 22, 10, 42, 36, 34, 60, 50], status_col=5)
    # Production-readiness items
    ws2 = wb.create_sheet('Readiness items')
    sheet(ws2, ['Code', 'Item (from the production-readiness list)', 'Status', 'Integration feature(s)', 'Note'], [[r[0], r[1], r[2], r[3], r[4]] for r in PRD], [14, 52, 44, 24, 80], status_col=3)
    ws3 = wb.create_sheet('Findings'); sheet(ws3, ['Found by', 'What was wrong or surprising', 'What was done'], [list(f) for f in FINDINGS], [22, 90, 80])
    ws4 = wb.create_sheet('Not executed'); sheet(ws4, ['What was not run', 'Why not', 'Readiness item(s)', 'How to do it'], [list(n) for n in NOT_EXECUTED], [60, 44, 24, 60])
    # Summary with formulas
    ws0 = wb.create_sheet('Summary', 0); ws0.column_dimensions['A'].width = 48; ws0.column_dimensions['B'].width = 14; ws0.column_dimensions['C'].width = 80
    ws0['A1'] = 'MAU Virtual Practical Platform: integration batch 2 register'; ws0['A1'].font = Font(name=FONT, size=14, bold=True)
    ws0['A2'] = 'Counts below are formulas over the Register and Readiness items sheets.'; ws0['A2'].font = Font(name=FONT, size=10, italic=True)
    rows = [('Features in batch 2 (INT-149 to INT-211)', "=COUNTA(Register!A2:A500)", ''), ('GREEN: built and tested here', '=COUNTIF(Register!E2:E500,"GREEN")', 'Tests named per row; remaining limits named in "Not proven / limits".'),
            ('YELLOW: partly built or partly proven', '=COUNTIF(Register!E2:E500,"YELLOW")', 'The gap is named per row.'), ('BLACK: fully built, cannot be tested here', '=COUNTIF(Register!E2:E500,"BLACK")', 'Reason per row: no Docker, no nginx, no CI service, or an unapproved change to an original file.'),
            ('Readiness items: done and tested (batch 2)', '=COUNTIF(\'Readiness items\'!C2:C500,"Done and tested")', ''), ('Readiness items: done in batch 1', '=COUNTIF(\'Readiness items\'!C2:C500,"Done in batch 1")', ''), ('Readiness items: partly done', '=COUNTIF(\'Readiness items\'!C2:C500,"Partly done")', ''),
            ('Readiness items: black', '=COUNTIF(\'Readiness items\'!C2:C500,"Black*")', ''), ('Readiness items: need infrastructure or a third party', '=COUNTIF(\'Readiness items\'!C2:C500,"Not executed*")', ''), ('Readiness items: need your decision or an original-file change', '=COUNTIF(\'Readiness items\'!C2:C500,"Not built*")', ''), ('Readiness items in total', "=COUNTA('Readiness items'!A2:A500)", '')]
    for i, (a, f, n) in enumerate(rows, 4): ws0.cell(i, 1, a).font = base; c = ws0.cell(i, 2, f); c.font = Font(name=FONT, size=10, bold=True); ws0.cell(i, 3, n).font = base; ws0.cell(i, 3).alignment = wrap
    r0 = 4 + len(rows) + 1; ws0.cell(r0, 1, 'Colour key').font = Font(name=FONT, size=11, bold=True)
    for j, (k, t) in enumerate([('GREEN', 'built and tested in this build environment (green box)'), ('YELLOW', 'partly built, or built but only partly proven; the gap is named (yellow box)'), ('BLACK', 'fully built but cannot be tested here for lack of a dependency (black box)'), ('', 'blank: not built')]):
        a = ws0.cell(r0 + 1 + j, 1, k or '(blank)'); a.font = Font(name=FONT, size=10, bold=True, color='FFFFFF' if k == 'BLACK' else '000000'); a.border = border
        if k: a.fill = fills[k]
        ws0.cell(r0 + 1 + j, 3, t).font = base
    ws0.cell(r0 + 6, 1, 'Honesty notes').font = Font(name=FONT, size=11, bold=True)
    for j, t in enumerate(['Status comes from tests that were executed in this build (see tests/results). Nothing is marked green because it was written.', 'A green row can still list limits; read "Not proven / limits".', 'vbl/ and vtl/ are byte-identical to the originals (node tools/quality/preservation-gate.mjs).', 'Batch 1 (INT-101 to INT-148) is in integration/INT_FEATURE_REGISTER.json and documentation/integration/PRODUCTION_READINESS_STATUS.md.']):
        c = ws0.cell(r0 + 7 + j, 1, t); c.font = base; ws0.merge_cells(start_row=r0 + 7 + j, start_column=1, end_row=r0 + 7 + j, end_column=3); c.alignment = wrap; ws0.row_dimensions[r0 + 7 + j].height = 28
    wb.save(path)

def write_status_md():
    from collections import Counter
    c = Counter(e['status'] for e in E); L = ['# Integration batch 2: status (INT-149 to INT-211)', '',
      'Generated by `python3 tools/register/build.py` from the same data as `BATCH2_REGISTER.xlsx` (colour-coded: green built and tested, yellow partly proven, black built but cannot be tested here). `tests/unit/batch2-register.test.mjs` checks every file and test named here.', '',
      f'**{len(E)} features: {c["green"]} green, {c["yellow"]} yellow, {c["black"]} black.** vbl/ and vtl/ are byte-identical to the originals. Original suites in this tree: VBL 305 tests (route sweep 0 problems), VTL 521 tests, both passing, counts unchanged.', '',
      '## Black: fully built, cannot be tested here', '', '| Code | Feature | Why black |', '|---|---|---|', *[f'| {e["code"]} | {e["name"]} | {e["black"]} |' for e in E if e['status'] == 'black'], '',
      '## Yellow: partly built or partly proven', '', '| Code | Feature | The gap |', '|---|---|---|', *[f'| {e["code"]} | {e["name"]} | {e["unproven"]} |' for e in E if e['status'] == 'yellow'], '',
      '## Green: built and tested', '', '| Code | Feature | Limits that remain |', '|---|---|---|', *[f'| {e["code"]} | {e["name"]} | {e["unproven"] or "-"} |' for e in E if e['status'] == 'green'], '',
      '## Production-readiness list after batch 2', '', '| Code | Item | Status | Features | Note |', '|---|---|---|---|---|', *[f'| {r[0]} | {r[1]} | {r[2]} | {r[3]} | {r[4]} |' for r in PRD], '',
      '## What the tests found along the way', '', *[f'* **{a}**: {b} Result: {c_}' for a, b, c_ in FINDINGS], '',
      '## Not executed (and how to do it)', '', '| What | Why not | Items | How |', '|---|---|---|---|', *[f'| {a} | {b} | {c_} | {d} |' for a, b, c_, d in NOT_EXECUTED], '']
    open(os.path.join(ROOT, 'documentation', 'integration', 'BATCH2_STATUS.md'), 'w').write('\n'.join(L))

if __name__ == '__main__':
    write_status_md(); write_json(); out = os.path.join(ROOT, 'documentation', 'integration', 'BATCH2_REGISTER.xlsx'); build_xlsx(out)
    from collections import Counter; print(Counter(e['status'] for e in E), len(E), 'features;', len(PRD), 'readiness items'); print('wrote', out)
