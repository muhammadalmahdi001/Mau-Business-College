#!/usr/bin/env python3
"""A47: writes two columns into the verified register: K 'Screen' and L 'Screen evidence'. Never touches the blue box or the Verified column.
Run after scripts/lms-ui-gap.py and scripts/gen-a47-workspace.py.
Screen values: 'Page' (a hand-built page calls the feature's routes), 'Workspace' (no hand-built page; the A47 workspace screen does),
'Page + Workspace' (hand-built page for part, workspace for the rest), 'No screen needed' (callbacks/webhooks, internal gates and rules), 'Unclassified' (no route found for the row)."""
import json, re, glob, pathlib, openpyxl
from openpyxl.styles import Font
root = pathlib.Path(__file__).resolve().parent.parent
gap = json.load(open(root / "docs/ui-gap.json")); wmap = json.load(open(root / "docs/workspace-map.json"))
bo = json.load(open(root / "docs/backend-only-endpoints.json")); bo_paths = {(b["method"], b["path"]) for b in bo}
by = {}
for e in gap["endpoints"]:
    for c in e["codes"]: by.setdefault(c, []).append(e)
GEN = ("/lib/workspace/", "/lib/workspace-index", "/pages/workspace/", "/components/workspace/")
fe = "\n".join(open(f, errors="replace").read() for f in glob.glob(str(root / "frontend/src/**/*.ts*"), recursive=True) if not any(g in f for g in GEN))
fe_codes = set(re.findall(r"\b[A-Z]{2,6}\d{3}\b", fe))
FILES = {pathlib.Path(f).stem for f in glob.glob(str(root / "frontend/src/**/*.tsx"), recursive=True)}
def note_evidence(text):
    """Older rows have no route markers; their verification note usually names the page or the route it traced. Accept only a page/component file that exists, or a route path the frontend really calls."""
    hits = [w for w in re.findall(r"\b([A-Z][A-Za-z0-9]{4,})(?:\.tsx)?\b", text or "") if w in FILES]
    paths = [p for p in re.findall(r"(?:GET|POST|PUT|DELETE)?\s*(/[a-z][\w./:-]{3,})", text or "") if p.rstrip("/") in fe and not p.startswith("/api/api")]
    return hits[:2], paths[:2]
# Rows that are properties of the server, build or pipeline: no person operates them from a page (judged from the row text; each carries its reason).
SERVER_ONLY = {c: w for w, cs in {
 "server configuration, boot checks and platform design": "LMS010 LMS011 LMS012 LMS014 LMS017 LMS018 LMS033 DEV014 DEV015 DEV026 PERF009 PERF011 PERF012",
 "request-level security enforced on every route": "SEC004 SEC005 SEC007 SEC012 SEC013 SEC016 SEC024 SEC056 FIL003 FIL004 FIL013 FIL014 FIL016 FIL017 INTG038 INTG039 INTG040 INTG044 INTG045 INTG046 DEV007 DEV008 DEV009",
 "test pack or release pipeline (run by CI, results shown in the A45/A46 consoles)": "TST002 TST003 TST005 TST006 TST011 TST013 TST018 TST029 TST030 TST031 REL001 REL004 REL006 REL011 REL017",
}.items() for c in cs.split()}
# Weaker, route-level evidence for old rows: backend files that name the code, the route files importing them, and whether a hand-built page calls that router.
BE = {}
for f in glob.glob(str(root / "backend/src/**/*.ts"), recursive=True):
    t = open(f, errors="replace").read()
    for c in set(re.findall(r"\b[A-Z]{2,6}\d{3}\b", t)): BE.setdefault(c, []).append(pathlib.Path(f))
ROUTE_UI = {}
for e in gap["endpoints"]: ROUTE_UI.setdefault(e["file"], []).append(e["ui"])
ROUTE_IMPORTS = {}
for f in glob.glob(str(root / "backend/src/routes/*.ts")):
    for m in re.finditer(r'from "\.\./lib/([\w.-]+?)(?:\.js)?"', open(f, errors="replace").read()): ROUTE_IMPORTS.setdefault(m.group(1), set()).add(pathlib.Path(f).stem)
def route_level(code):
    out = set()
    for f in BE.get(code, []):
        if f.parent.name == "routes": out.add(f.stem)
        else: out |= ROUTE_IMPORTS.get(f.stem, set())
    return sorted(r for r in out if any(ROUTE_UI.get(r, [])))
INTERNAL = {}
for f in glob.glob(str(root / "backend/src/lib/*.ts")):
    h = open(f, errors="replace").readline()
    for a, b in re.findall(r"\b([A-Z]{2,6})(\d{3})\b", h): INTERNAL.setdefault(a + b, []).append(pathlib.Path(f).stem)
path = root / "docs/MEASUR_LMS_Master_Checklist_verified.xlsx"
wb = openpyxl.load_workbook(path); ws = wb["Checklist"]
hdr = [c.value for c in ws[1]]
for col, name in ((11, "Screen"), (12, "Screen evidence")):
    ws.cell(1, col, name).font = Font(bold=True)
from collections import Counter
tally = Counter()
for r in ws.iter_rows(min_row=2):
    code = r[1].value
    if not code: continue
    eps = by.get(code, [])
    shown = [e for e in eps if e["ui"]]; hidden = [e for e in eps if not e["ui"] and (e["method"], e["path"]) not in bo_paths]
    cb = [e for e in eps if (e["method"], e["path"]) in bo_paths]
    if eps and shown and hidden and code in wmap: v, ev = "Page + Workspace", f"{len(shown)} of {len(eps)} routes called by a page; the other {len(hidden)} are on /admin|trainer|student/workspace/{wmap[code]['area']}/{code}"
    elif eps and shown: v, ev = "Page", f"{len(shown)} route(s) called from a hand-built page ({shown[0]['path'].split('/')[2] if shown[0]['path'].count('/') > 1 else ''})" + (f"; {len(cb)} callback route(s) need no screen" if cb else "")
    elif hidden and code in wmap: v, ev = "Workspace", f"/{'|'.join(wmap[code]['portals'])}/workspace/{wmap[code]['area']}/{code}: {wmap[code]['ops']} operation(s) on a working screen"
    elif cb and not hidden: v, ev = "No screen needed", f"{len(cb)} signed callback/webhook/key route(s), called by another system"
    elif not eps and any(note_evidence((r[8].value or "") + " " + (r[5].value or ""))):
        h, pp = note_evidence((r[8].value or "") + " " + (r[5].value or "")); v, ev = "Page", "verification note names " + ", ".join(h + pp) + " (exists in frontend/src; no route marker found by the A47 map)"
    elif not eps and code in fe_codes: v, ev = "Page", "code named in frontend source (older batch, UI traced when it went blue); no route marker found by the A47 map"
    elif not eps and code not in SERVER_ONLY and route_level(code): v, ev = "Page", "route-level only: " + ", ".join(route_level(code)[:3]) + " (a page calls that router; the row itself was not individually matched to a call)"
    elif code in SERVER_ONLY and not eps: v, ev = "No screen needed", SERVER_ONLY[code]
    elif not eps and code in INTERNAL and not hidden: v, ev = "No screen needed", f"no route; called inside the server by {', '.join(INTERNAL[code][:2])}"
    else: v, ev = "Unclassified", "no route or page found by the A47 map; read the code before claiming a screen"
    ws.cell(r[0].row, 11, v); ws.cell(r[0].row, 12, ev); tally[v] += 1
wb.save(path)
print(dict(tally))
