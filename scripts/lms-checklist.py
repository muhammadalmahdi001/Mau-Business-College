#!/usr/bin/env python3
"""Cheap access to the LMS master checklist so an agent never has to open the workbook by hand.

  python3 scripts/lms-checklist.py black [MODULE]              A46: black rows with what is missing to test them
  python3 scripts/lms-checklist.py stats                      progress per module
  python3 scripts/lms-checklist.py todo [MODULE] [-n 40]      Built rows not yet blue, compact (code | feature | gap note)
  python3 scripts/lms-checklist.py todo [MODULE] --status Partial|"Not built" [-n 40]   rows outside the Built set (A28: 709 Partial, 472 Not built)
  python3 scripts/lms-checklist.py plan                       every status per module (the whole 2010-row picture)
  python3 scripts/lms-checklist.py show CODE [CODE...]        full row text for a few codes
  python3 scripts/lms-checklist.py mark CODE "note" ["fix"]   turn a row blue (Verified) and record how it was traced
  python3 scripts/lms-checklist.py mark-file FILE.tsv         many rows: CODE<TAB>note<TAB>fix per line
  python3 scripts/lms-checklist.py mark-black-file FILE.tsv   BLACK box (A31): fully built but NOT tested; CODE<TAB>what is missing to test it<TAB>what was built
  (add --promote to either mark command to turn a Partial/Not built row into Built when the feature is now fully built)

Rules the workbook follows: only 'Built' rows are worked on; blue box (fill 0070C0) + Verified = traced UI -> route ->
service -> rules, with any gap fixed. Nothing here claims a live run unless the note says so.
"""
import sys
from pathlib import Path
import openpyxl
from openpyxl.styles import PatternFill

PATH = Path(__file__).resolve().parent.parent / "docs" / "MEASUR_LMS_Master_Checklist_verified.xlsx"
BLUE = PatternFill("solid", fgColor="FF0070C0")
BLACK = PatternFill("solid", fgColor="FF000000")  # A31: fully built, could not be tested (no browser / DB / dependency)

def load():
    wb = openpyxl.load_workbook(PATH)
    return wb, wb["Checklist"]

def rows(ws):
    for r in ws.iter_rows(min_row=2):
        yield r

def module_key(code): return "".join(ch for ch in code if ch.isalpha())

def main(a):
    if not a: print(__doc__); return
    wb, ws = load(); cmd = a[0]
    if cmd == "black":  # A46: list the black rows (built, untested) with what is missing to test them; optional module filter, e.g. black AI
        want = a[1].upper() if len(a) > 1 and not a[1].startswith("-") else None
        for r in rows(ws):
            if r[7].value == "Built - untested" and (not want or module_key(r[1].value) == want): print(f"{r[1].value} | {str(r[8].value or '')[:110]}")
        return
    if cmd == "stats":
        from collections import Counter
        built, ver, blk = Counter(), Counter(), Counter()
        for r in rows(ws):
            k = module_key(r[1].value)
            if r[3].value == "Built": built[k] += 1
            if r[7].value == "Verified": ver[k] += 1
            if r[7].value == "Built - untested": blk[k] += 1
        print(f"Built {sum(built.values())}  Verified(blue) {sum(ver.values())}  Black(built, untested) {sum(blk.values())}  Built-not-marked {sum(built.values()) - sum(ver.values()) - sum(blk.values())}")
        for k in sorted(built): 
            left = built[k] - ver[k] - blk[k]
            if left: print(f"  {k:6} built {built[k]:3}  blue {ver[k]:3}  left {left:3}")
    elif cmd == "todo":
        n = int(a[a.index("-n") + 1]) if "-n" in a else 40
        status = a[a.index("--status") + 1] if "--status" in a else "Built"
        rest = [x for i, x in enumerate(a[1:], 1) if not x.startswith("-") and not (i > 1 and a[i - 1] in ("-n", "--status"))]
        mod = rest[0] if rest else None
        shown = 0
        for r in rows(ws):
            if r[3].value == status and r[7].value not in ("Verified", "Built - untested") and (not mod or module_key(r[1].value) == mod.upper()):
                gap = (r[8].value or "")[:110] if r[7].value == "Gap found" else ""
                print(f"{r[1].value} | {r[2].value}" + (f" | GAP: {gap}" if gap else ""))
                shown += 1
                if shown >= n: break
    elif cmd == "plan":
        from collections import Counter, defaultdict
        t = defaultdict(Counter)
        for r in rows(ws):
            if r[1].value: t[module_key(r[1].value)][r[3].value] += 1
        print("MOD     Built Partial NotBuilt")
        for k in sorted(t): print(f"{k:6} {t[k]['Built']:5} {t[k]['Partial']:7} {t[k]['Not built']:8}")
    elif cmd == "show":
        for r in rows(ws):
            if r[1].value in a[1:]:
                print(f"{r[1].value} | {r[2].value} | {r[3].value} | {r[7].value}\n  evidence: {r[5].value}\n  notes: {r[8].value}\n  fix: {r[9].value}\n")
    elif cmd in ("mark", "mark-file", "mark-black-file"):
        black = cmd == "mark-black-file"
        items = []
        if cmd == "mark": items.append((a[1], a[2], a[3] if len(a) > 3 else ""))
        else:
            for line in Path(a[1]).read_text().splitlines():
                if line.strip():
                    p = line.split("\t"); items.append((p[0], p[1], p[2] if len(p) > 2 else ""))
        want = {c: (n, f) for c, n, f in items}; done = 0
        for r in rows(ws):
            c = r[1].value
            if c in want:
                if r[3].value != "Built":
                    if "--promote" not in a: print("skip (not Built; add --promote only if the feature is now fully built and traced):", c); continue
                    r[3].value = "Built"
                r[0].fill = BLACK if black else BLUE; r[7].value = "Built - untested" if black else "Verified"; r[8].value = want[c][0]; r[9].value = want[c][1] or None; done += 1
        wb.save(PATH); print(f"marked {done} of {len(want)}")
    else: print(__doc__)

main(sys.argv[1:])
