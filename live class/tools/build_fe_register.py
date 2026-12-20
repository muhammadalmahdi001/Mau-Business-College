#!/usr/bin/env python3
"""Builds registers/FRONTEND_REGISTER_L1.md and .xlsx from fe_features.py and frontend/WIRING.json.
Colour scheme (same as the backend register): green = built, yellow = partly built, blank = not built,
black = fully built but cannot be tested in this environment."""
import json, os, sys, glob, re
sys.path.insert(0, os.path.dirname(__file__))
from fe_features import F
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
wiring = json.load(open(os.path.join(ROOT, 'frontend/WIRING.json')))
NAME = {'B': 'Built', 'P': 'Partly built', 'U': 'Not built', 'K': 'Built, cannot be tested here'}

def endpoints_for(files):
    out = set()
    for f in [x.strip() for x in files.split(',') if x.strip()]:
        key = 'frontend/js/' + f if not f.startswith(('css', 'fonts')) and f.endswith('.js') else None
        if not key: continue
        for w in wiring:
            if key in w['files']: out.add(w['call'])
    return sorted(out)

def loc(path):
    p = os.path.join(ROOT, 'frontend', path if path.endswith(('.css', '.json', '.html', '.webmanifest', '.svg')) and '/' in path and not path.startswith('js/') else ('js/' + path if path.endswith('.js') and not path.startswith('js/') and path != 'sw.js' else path))
    return sum(1 for l in open(p, encoding='utf8') if l.strip()) if os.path.isfile(p) else 0

rows = []
for i, (area, feat, what, files, st, ver, note) in enumerate(F, 1):
    ep = endpoints_for(files)
    lines = sum(loc(f.strip()) for f in files.split(',') if f.strip() and not f.strip().endswith('/')) if files else 0
    rows.append(dict(id=f'FE-{i:03d}', area=area, feat=feat, what=what, files=files, status=st, ver=ver, note=note, endpoints=ep, lines=lines))

os.makedirs(os.path.join(ROOT, 'registers'), exist_ok=True)

# ---------- Excel
wb = Workbook()
GREEN, YELLOW, BLACK = PatternFill('solid', fgColor='1E7B4A'), PatternFill('solid', fgColor='F2C46D'), PatternFill('solid', fgColor='14201C')
HEAD = PatternFill('solid', fgColor='0F5C4D')
thin = Side(style='thin', color='B9C0BA'); border = Border(top=thin, bottom=thin, left=thin, right=thin)
F_BASE = Font(name='Arial', size=10)

ws = wb.active; ws.title = 'Register'
cols = [('ID', 9), ('Area', 22), ('Feature', 34), ('What it does', 62), ('Status', 22), ('Checked', 17), ('Frontend files', 38), ('Backend routes used', 11), ('Lines in files', 9), ('Notes', 52)]
ws.append([c for c, _ in cols])
for r in rows:
    ws.append([r['id'], r['area'], r['feat'], r['what'], NAME[r['status']], r['ver'] or '—', r['files'] or '—', len(r['endpoints']), r['lines'], r['note']])
for j, (_, w) in enumerate(cols, 1):
    ws.column_dimensions[get_column_letter(j)].width = w
    c = ws.cell(1, j); c.font = Font(name='Arial', bold=True, color='FFFFFF', size=10); c.fill = HEAD; c.alignment = Alignment(vertical='center', wrap_text=True); c.border = border
ws.row_dimensions[1].height = 30
for i, r in enumerate(rows, 2):
    for j in range(1, len(cols) + 1):
        c = ws.cell(i, j); c.font = F_BASE; c.alignment = Alignment(vertical='top', wrap_text=True); c.border = border
    box = ws.cell(i, 1)  # the colour box is the ID cell
    if r['status'] == 'B': box.fill = GREEN; box.font = Font(name='Arial', size=10, bold=True, color='FFFFFF')
    elif r['status'] == 'P': box.fill = YELLOW; box.font = Font(name='Arial', size=10, bold=True, color='14201C')
    elif r['status'] == 'K': box.fill = BLACK; box.font = Font(name='Arial', size=10, bold=True, color='FFFFFF')
    ws.cell(i, 8).alignment = Alignment(horizontal='right', vertical='top'); ws.cell(i, 9).alignment = Alignment(horizontal='right', vertical='top')
ws.freeze_panes = 'D2'; ws.auto_filter.ref = f'A1:{get_column_letter(len(cols))}{len(rows) + 1}'
last = len(rows) + 1

# ---------- Summary (formulas over the Register sheet)
sm = wb.create_sheet('Summary', 0)
sm['A1'] = 'MAU Business College Live Class: frontend register, batch L1'; sm['A1'].font = Font(name='Arial', size=14, bold=True, color='0F5C4D')
sm['A2'] = 'Colour box on each row: green = built, yellow = partly built, no colour = not built, black = fully built but cannot be tested in this environment.'
sm['A2'].font = Font(name='Arial', size=10, italic=True)
sm.append([])
sm.append(['Status', 'Features', 'Share'])
for c in 'ABC': sm[f'{c}4'].font = Font(name='Arial', bold=True, color='FFFFFF'); sm[f'{c}4'].fill = HEAD
status_rows = [('Built', GREEN, 'FFFFFF'), ('Partly built', YELLOW, '14201C'), ('Not built', None, None), ('Built, cannot be tested here', BLACK, 'FFFFFF')]
for k, (label, fill, ink) in enumerate(status_rows, 5):
    sm[f'A{k}'] = label; sm[f'B{k}'] = f'=COUNTIF(Register!$E$2:$E${last},A{k})'; sm[f'C{k}'] = f'=B{k}/$B$9'
    sm[f'C{k}'].number_format = '0%'
    if fill: sm[f'A{k}'].fill = fill; sm[f'A{k}'].font = Font(name='Arial', bold=True, color=ink)
sm['A9'] = 'Total'; sm['B9'] = '=SUM(B5:B8)'; sm['C9'] = '=SUM(C5:C8)'; sm['C9'].number_format = '0%'
for c in 'ABC': sm[f'{c}9'].font = Font(name='Arial', bold=True)
sm['A11'] = 'Checked how'; sm['B11'] = 'Features'
for c in 'AB': sm[f'{c}11'].font = Font(name='Arial', bold=True, color='FFFFFF'); sm[f'{c}11'].fill = HEAD
for k, label in enumerate(['Browser-tested', 'Static check', 'Cannot test here'], 12):
    sm[f'A{k}'] = label; sm[f'B{k}'] = f'=COUNTIF(Register!$F$2:$F${last},A{k})'
sm['A15'] = 'By area'; sm['B15'] = 'Features'; sm['C15'] = 'Built'; sm['D15'] = 'Partly'; sm['E15'] = 'Not built'; sm['F15'] = 'Black'
for c in 'ABCDEF': sm[f'{c}15'].font = Font(name='Arial', bold=True, color='FFFFFF'); sm[f'{c}15'].fill = HEAD
areas = []
for r in rows:
    if r['area'] not in areas: areas.append(r['area'])
for k, a in enumerate(areas, 16):
    sm[f'A{k}'] = a
    sm[f'B{k}'] = f'=COUNTIF(Register!$B$2:$B${last},A{k})'
    for col, lab in zip('CDEF', [x[0] for x in status_rows]):
        sm[f'{col}{k}'] = f'=COUNTIFS(Register!$B$2:$B${last},$A{k},Register!$E$2:$E${last},"{lab}")'
end = 15 + len(areas)
sm[f'A{end+2}'] = 'Frontend size'; sm[f'A{end+2}'].font = Font(name='Arial', bold=True)
meta = json.load(open(os.path.join(ROOT, 'frontend/SIZE.json')))
for k, (label, val) in enumerate(meta.items(), end + 3):
    sm[f'A{k}'] = label; sm[f'B{k}'] = val; sm[f'B{k}'].font = Font(name='Arial', color='0000FF'); sm[f'B{k}'].number_format = '#,##0'
for rr in sm.iter_rows(min_row=1, max_row=sm.max_row):
    for c in rr:
        if c.font.name != 'Arial': c.font = Font(name='Arial', size=10, bold=c.font.bold, color=c.font.color)
sm.column_dimensions['A'].width = 40
for c in 'BCDEF': sm.column_dimensions[c].width = 14

# ---------- Wiring sheet
wi = wb.create_sheet('Backend wiring')
wi.append(['Frontend call', 'Backend route', 'Frontend files'])
for c in range(1, 4):
    wi.cell(1, c).font = Font(name='Arial', bold=True, color='FFFFFF'); wi.cell(1, c).fill = HEAD
for w in sorted(wiring, key=lambda x: x['call']):
    wi.append([w['call'], w['route'] or 'NO ROUTE', ', '.join(w['files'])])
for rr in wi.iter_rows(min_row=2):
    for c in rr: c.font = F_BASE
wi.column_dimensions['A'].width = 62; wi.column_dimensions['B'].width = 62; wi.column_dimensions['C'].width = 70
wi.freeze_panes = 'A2'; wi.auto_filter.ref = f'A1:C{wi.max_row}'

# ---------- Files sheet
fl = wb.create_sheet('Files')
fl.append(['File', 'Non-blank lines'])
for c in (1, 2): fl.cell(1, c).font = Font(name='Arial', bold=True, color='FFFFFF'); fl.cell(1, c).fill = HEAD
for p in meta_files if False else []: pass
files = json.load(open(os.path.join(ROOT, 'frontend/FILES.json')))
for name, n in files:
    fl.append([name, n])
fl.append(['Total', f'=SUM(B2:B{len(files)+1})'])
for rr in fl.iter_rows(min_row=2):
    for c in rr: c.font = F_BASE
fl.cell(fl.max_row, 1).font = Font(name='Arial', bold=True); fl.cell(fl.max_row, 2).font = Font(name='Arial', bold=True)
fl.column_dimensions['A'].width = 56; fl.column_dimensions['B'].width = 16
wb.save(os.path.join(ROOT, 'registers/FRONTEND_REGISTER_L1.xlsx'))

# ---------- Markdown
counts = {k: sum(1 for r in rows if r['status'] == k) for k in 'BPUK'}
md = ['# Frontend register, batch L1', '',
      'Honest register of the live-class frontend, written from the code that is in `frontend/`. Nothing here is copied from earlier registers.', '',
      '**Colour key** (same as the backend register): 🟩 built · 🟨 partly built · ⬜ not built · ⬛ fully built but cannot be tested in this environment.', '',
      f'**Totals:** {len(rows)} features. 🟩 {counts["B"]} built · 🟨 {counts["P"]} partly built · ⬜ {counts["U"]} not built · ⬛ {counts["K"]} black.', '',
      '"Checked" says how each feature was looked at: *Browser-tested* means a real headless Chromium drove it against the real backend; *Static check* means the code parses and every API call it makes matches a backend route, but nobody pressed the button; *Cannot test here* means it needs real devices, networks or accounts.', '']
icon = {'B': '🟩', 'P': '🟨', 'U': '⬜', 'K': '⬛'}
for a in dict.fromkeys(r['area'] for r in rows):
    md += [f'## {a}', '', '| | ID | Feature | What it does | Checked | Files | Notes |', '|---|---|---|---|---|---|---|']
    for r in [x for x in rows if x['area'] == a]:
        md.append(f"| {icon[r['status']]} | {r['id']} | {r['feat']} | {r['what']} | {r['ver'] or '—'} | {('`' + r['files'].replace(', ', '`, `') + '`') if r['files'] else '—'} | {r['note'] or ''} |")
    md.append('')
open(os.path.join(ROOT, 'registers/FRONTEND_REGISTER_L1.md'), 'w').write('\n'.join(md))
print(len(rows), counts)
