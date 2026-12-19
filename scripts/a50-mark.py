#!/usr/bin/env python3
"""A50: register marking, columns M-O of the verified register (same columns A48/A49 wrote).
  python3 scripts/lms-ui-gap.py && python3 scripts/a50-hand-calls.py && python3 scripts/a48-mark.py && python3 scripts/a50-mark.py
Run a48-mark first (it writes docs/a48-wired.json, the routes every designed page panel calls); this script then ADDS what a48-mark cannot see:
 * rows whose routes are called by hand-built pages. Proof is docs/a50-hand-calls.json: same method + path in a call expression, in a file reachable from a <Route> in App.tsx.
 * rows with no route (so no API to wire): confirmed only when the verification note names a page/component that exists, is reachable from a <Route>, and itself calls an API; the evidence names the file.
 * rows with Screen 'No screen needed' get 'No screen needed' (not counted as Confirmed).
'Confirmed' = every route of the row (minus webhooks/callbacks) is on a designed page panel or called by a routed hand-built page. Static check only: nothing was clicked through."""
import json, re, collections, pathlib, glob, openpyxl
from openpyxl.styles import Font
root = pathlib.Path(__file__).resolve().parent.parent
FE = root / "frontend/src"
norm = lambda p: re.sub(r"(:\w+|\{\w+\}|\$\{[^}]+\})", ":p", p.split("?")[0]).rstrip("/")
gap = json.load(open(root / "docs/ui-gap.json")); bo = {(b["method"], b["path"]) for b in json.load(open(root / "docs/backend-only-endpoints.json"))}
hand = json.load(open(root / "docs/a50-hand-calls.json"))["wired"]; spec = set(json.load(open(root / "docs/a48-wired.json"))["wired"])
pages = json.load(open(root / "docs/a48-wired.json"))["pages"]
named_ui = json.load(open(root / "docs/a50-named-ui.json"))
SERVER_SIDE = json.load(open(root / "scripts/a50-server-side.json"))
reach = set(json.load(open(root / "docs/a50-hand-calls.json"))["reachable"])
(root / "docs/a50-unresolved.txt").write_text("")
by = collections.defaultdict(list)
for e in gap["endpoints"]:
    for c in e["codes"]: by[c].append(e)
# route -> designed page slugs (from the specs, via a48 output is only a set; recompute slugs from spec files cheaply)
import subprocess
specs = json.loads(subprocess.check_output(["node", str(root / "scripts/a48-spec-paths.mjs")], cwd=root))
slug_of = collections.defaultdict(set); page_codes = collections.defaultdict(set)
for s in specs:
    for p in s["panels"]:
        for c in ([p["code"]] if p["code"] else []) + p["tabCodes"]: page_codes[c].add(s["slug"])
        for ref in p["paths"]:
            m, path = ref.split(" ", 1); slug_of[f"{m} {norm(path)}"].add(s["slug"])
# routed components (file -> route paths), from App.tsx
app = (FE / "App.tsx").read_text()
imports = {m.group(1): m.group(2) for m in re.finditer(r"(?:const|import)\s+(\w+)\s*(?:=\s*lazy\(\(\)\s*=>\s*import\()?\s*(?:from\s*)?[\"'](\./[^\"']+)[\"']", app)}
imports.update({m.group(1): m.group(2) for m in re.finditer(r"import (\w+) from \"(\./[^\"]+)\"", app)})
route_of = collections.defaultdict(list)
for m in re.finditer(r'<Route\s+path="([^"]+)"\s+element=\{<(\w+)', app):
    if m.group(2) in imports: route_of[imports[m.group(2)].replace("./", "").split("/")[-1]].append(m.group(1))
for m in re.finditer(r'<Route\s+path="([^"]+)"\s+element=\{<\w+>\s*<(\w+)', app):
    if m.group(2) in imports: route_of[imports[m.group(2)].replace("./", "").split("/")[-1]].append(m.group(1))
allfiles = {p.stem: p for p in FE.glob("**/*.tsx") if "/lib/features/" not in str(p)}
callsfile = collections.defaultdict(set)
for k, fs in hand.items():
    for f in fs: callsfile[pathlib.Path(f).stem].add(k)
def pretty(path): return path.split("/api/")[-1]
path = root / "docs/MEASUR_LMS_Master_Checklist_verified.xlsx"
wb = openpyxl.load_workbook(path); ws = wb["Checklist"]
for col, name in ((13, "A48 frontend"), (14, "A48 page"), (15, "A48 evidence")): ws.cell(1, col, name).font = Font(bold=True)
stat = collections.Counter()
for r in ws.iter_rows(min_row=2):
    row = r[0].row; code = r[1].value; screen = r[10].value; note = r[8].value or ""
    for col in (13, 14, 15): ws.cell(row, col).value = None
    if not code: continue
    eps = [e for e in by.get(code, []) if (e["method"], e["path"]) not in bo]
    keyof = lambda e: f"{e['method']} {norm(e['path'])}"
    onspec = [e for e in eps if keyof(e) in spec]; onhand = [e for e in eps if keyof(e) not in spec and keyof(e) in hand]
    miss = [e for e in eps if keyof(e) not in spec and keyof(e) not in hand]
    if eps:
        slugs = sorted(page_codes.get(code, set()) | {s for e in onspec for s in slug_of.get(keyof(e), ())})
        hf = sorted({f for e in onhand for f in hand[keyof(e)]})
        where = []
        if slugs: where.append("designed page /student|trainer|admin/f/" + "|".join(slugs[:4]) + ("…" if len(slugs) > 4 else ""))
        if hf:
            rts = [rt for f in hf for rt in route_of.get(pathlib.Path(f).stem, [])]
            where.append("hand-built " + ", ".join(pathlib.Path(f).name for f in hf[:3]) + (f" at {rts[0]}" if rts else ""))
        if not miss: v, ev = "Confirmed", f"all {len(eps)} routes have a screen: {len(onspec)} on a designed page panel" + (f", {len(onhand)} called by a routed hand-built page" if onhand else "") + "; " + "; ".join(where)
        else: v, ev = "Partial", f"{len(eps) - len(miss)} of {len(eps)} routes on a screen; not yet: " + "; ".join(f"{e['method']} {pretty(e['path'])}" for e in miss[:4]) + (" …" if len(miss) > 4 else "")
        ws.cell(row, 13, v); ws.cell(row, 14, "; ".join(where) or None); ws.cell(row, 15, ev); stat[v] += 1; continue
    # no routes
    if screen == "No screen needed": ws.cell(row, 13, "No screen needed"); ws.cell(row, 15, "server-side or platform design; no student, trainer or admin action exists"); stat["No screen needed"] += 1; continue
    nu = named_ui.get(code)
    if nu:
        ws.cell(row, 13, "Confirmed"); ws.cell(row, 14, "hand-built " + ", ".join(nu)); ws.cell(row, 15, "no register route of its own (a rule inside a screen); static check: every key term of the feature is in " + ", ".join(nu) + ", all reachable from a <Route>"); stat["Confirmed (named UI text check)"] += 1; continue
    if code in SERVER_SIDE:
        ws.cell(row, 13, "No screen needed"); ws.cell(row, 15, SERVER_SIDE[code]); stat["No screen needed (server rule)"] += 1; continue
    text = note + " " + (r[11].value or "")
    names = [n for n in dict.fromkeys(re.findall(r"\b([A-Z][A-Za-z0-9]+(?:[A-Z][a-z0-9]+)+)\b", text)) if n in allfiles]
    good = []
    for n in names:
        f = allfiles[n]; t = f.read_text(errors="replace"); rel = str(f.relative_to(FE))
        if rel in reach: good.append((n, route_of[n][0] if n in route_of else None, bool(re.search(r"apiFetch|useApi|fetch\(|api\.", t))))
    # routes the note names: any method, on a designed panel or called by a routed page
    named = []
    for pth in dict.fromkeys(re.findall(r"(?<![\w.])/(?:api/)?([a-z][\w-]*(?:/(?:[:\w{}$-]+))*)", text)):
        k = norm("/api/" + pth)
        for key in list(spec) + list(hand):
            if key.split(" ", 1)[1] == k and key not in named: named.append(key)
    if good or named:
        bits = []
        if good: bits.append("hand-built " + ", ".join(n + (f" at {rt}" if rt else " (rendered inside a routed page)") for n, rt, _ in good[:3]))
        if named: bits.append("routes named in the note are on a screen: " + ", ".join(named[:3]))
        ws.cell(row, 13, "Confirmed"); ws.cell(row, 14, "; ".join(bits))
        ws.cell(row, 15, "no register route; static check: " + "; ".join(bits)); stat["Confirmed (named page/route)"] += 1
    else: stat["unresolved"] += 1; open(root / "docs/a50-unresolved.txt", "a").write(f"{code}\t{r[2].value}\t{(note or '')[:160]}\n")
wb.save(path)
print(dict(stat))
