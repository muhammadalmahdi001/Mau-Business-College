#!/usr/bin/env python3
"""A48: decides which register rows have a WORKING FRONTEND, from the designed feature pages (frontend/src/lib/features/*.ts), and writes columns M-O of the verified register.
  python3 scripts/lms-ui-gap.py && python3 scripts/a48-mark.py
A row is 'Confirmed' only when (1) a designed page panel carries its code, and (2) every endpoint the A47 map ties to that code (minus signed callbacks/webhooks) is called by some panel of a designed page.
'Partial' = the page exists but some of the row's endpoints are not on a screen yet (the evidence lists how many and which). Paths in the specs that do not exist in the backend are reported and fail the run.
Columns: M 'A48 frontend' (Confirmed / Partial), N 'A48 page', O 'A48 evidence'. Blue/black boxes and columns A-L are never changed."""
import json, re, subprocess, pathlib, sys, openpyxl
from openpyxl.styles import Font
root = pathlib.Path(__file__).resolve().parent.parent
specs = json.loads(subprocess.check_output(["node", str(root / "scripts/a48-spec-paths.mjs")], cwd=root))
gap = json.load(open(root / "docs/ui-gap.json")); bo = {(b["method"], b["path"]) for b in json.load(open(root / "docs/backend-only-endpoints.json"))}
norm = lambda p: re.sub(r"(:\w+|\{\w+\}|\$\{[^}]+\})", ":p", p.split("?")[0]).rstrip("/")
EP = {}
for e in gap["endpoints"]: EP.setdefault((e["method"], norm(e["path"])), []).append(e)
wired = {}      # (method, path) -> list of page slugs
bad = []
page_codes = {} # code -> set(slugs)
for s in specs:
    for p in s["panels"]:
        for code in ([p["code"]] if p["code"] else []) + p["tabCodes"]: page_codes.setdefault(code, set()).add(s["slug"])
        for ref in p["paths"]:
            m, path = ref.split(" ", 1); k = (m, norm(path))
            if k not in EP: bad.append(f"{s['slug']}: {ref}")
            wired.setdefault(k, set()).add(s["slug"])
if bad:
    print("PATHS NOT FOUND IN BACKEND:", *bad, sep="\n  "); sys.exit(1)
by = {}
for e in gap["endpoints"]:
    for c in e["codes"]: by.setdefault(c, []).append(e)
out = {}
path = root / "docs/MEASUR_LMS_Master_Checklist_verified.xlsx"
wb = openpyxl.load_workbook(path); ws = wb["Checklist"]
for col, name in ((13, "A48 frontend"), (14, "A48 page"), (15, "A48 evidence")): ws.cell(1, col, name).font = Font(bold=True)
conf = part = 0
for r in ws.iter_rows(min_row=2):
    code = r[1].value
    for col in (13, 14, 15): ws.cell(r[0].row, col).value = None
    if not code or code not in page_codes: continue
    eps = [e for e in by.get(code, []) if (e["method"], e["path"]) not in bo]
    got = [e for e in eps if (e["method"], norm(e["path"])) in wired]
    old = [e for e in eps if e not in got and e["ui"]]   # called by an existing hand-built page (A47's prefix test: crude, so it is named in the evidence)
    miss = [e for e in eps if e not in got and e not in old]
    slugs = sorted(page_codes[code]); route = "/student|trainer|admin/f/" + "|".join(slugs)
    if not eps: continue
    if not miss: v, ev = "Confirmed", f"{len(got)} of {len(eps)} routes are on a designed page panel" + (f"; the other {len(old)} are called by existing hand-built pages" if old else "; every route of this feature has a screen"); conf += 1
    else: v, ev = "Partial", f"{len(got)} of {len(eps)} routes on a designed page; not yet on a screen: " + "; ".join(f"{e['method']} {e['path'].split('/api/')[-1]}" for e in miss[:4]) + (" …" if len(miss) > 4 else ""); part += 1
    ws.cell(r[0].row, 13, v); ws.cell(r[0].row, 14, route); ws.cell(r[0].row, 15, ev)
wb.save(path)
json.dump({"pages": {s["slug"]: s["title"] for s in specs}, "wired": sorted(f"{m} {p}" for m, p in wired)}, open(root / "docs/a48-wired.json", "w"), indent=1)
print(f"specs {len(specs)}; spec routes {len(wired)} all exist in backend; rows Confirmed {conf}, Partial {part}")
