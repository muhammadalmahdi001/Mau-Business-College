#!/usr/bin/env python3
"""Frontend register: which backend features have a HAND-BUILT screen, which only have a generated form, and which are partly covered.

  python3 scripts/fe-register.py --batch A62        # rebuild/refresh docs/MEASUR_FRONTEND_REGISTER.xlsx from the code, then print what changed

Box (Status): Done = blue, Partial = yellow, Unbuilt = blank.
  Done     every route of the feature is called by a hand-built page that is reachable from a <Route> in App.tsx
           (or the feature has no route of its own and an earlier check found its rule in a routed hand-built page: Evidence type = Text match)
  Partial  some routes are on hand-built pages, the rest are only on a generated form
  Unbuilt  no route is on a hand-built page; only generated forms (designed feature pages lib/features, ops-configs, A43-A46 consoles, A47 workspace)
A "hand-built" page is any routed frontend file except: lib/features, lib/ops-configs, lib/workspace, pages|components/workspace, components/feature, pages/features,
AdminA42..A46Console and OpsConsole. A route counts as called when a string/template literal in such a file resolves (per-file and imported `const X = "/..."`)
to the route's path, with the same HTTP method when it can be read (useGet / apiFetch = GET, run(path, "POST"), method: "POST"); if the method cannot be read the
match is path-only and is flagged.

Manual columns survive a refresh: Override (Done|Partial|Unbuilt, wins over the computed status), Built in batch, Notes. A row that improves since the last run gets
the --batch value in "Built in batch" if that cell is empty. Needs: openpyxl, node + frontend/node_modules/esbuild (npm install in frontend/), the A47-A50 scripts.
Static check only: nothing is clicked through and nothing is run against a backend."""
import argparse, collections, glob, json, pathlib, re, subprocess, sys
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.formatting.rule import FormulaRule
from openpyxl.utils import get_column_letter

ap = argparse.ArgumentParser(); ap.add_argument("--batch", default=""); ap.add_argument("--no-prereq", action="store_true")
ap.add_argument("--out", default="docs/MEASUR_FRONTEND_REGISTER.xlsx"); args = ap.parse_args()
root = pathlib.Path(__file__).resolve().parent.parent; FE = root / "frontend/src"; OUT = root / args.out
if not args.no_prereq:
    for s in ("scripts/lms-ui-gap.py", "scripts/a50-hand-calls.py"):
        r = subprocess.run([sys.executable, str(root / s)], cwd=root, capture_output=True, text=True)
        if r.returncode: sys.exit(f"{s} failed:\n{r.stderr[-800:]}")
try: specs = json.loads(subprocess.check_output(["node", str(root / "scripts/a48-spec-paths.mjs")], cwd=root, stderr=subprocess.PIPE))
except Exception as e: sys.exit("node scripts/a48-spec-paths.mjs failed (run `npm install` in frontend/ so esbuild exists): " + str(e)[:300])

norm = lambda p: re.sub(r"(:\w+|\{\w+\}|\$\{[^}]+\})", ":p", p.split("?")[0]).rstrip("/")
gap = json.load(open(root / "docs/ui-gap.json"))
bo_list = json.load(open(root / "docs/backend-only-endpoints.json")); bo = {(b["method"], b["path"]) for b in bo_list}
BYPATH = collections.defaultdict(set)
for e in gap["endpoints"]: BYPATH[norm(e["path"])].add(e["method"])
allfiles = {p: p.read_text(errors="replace") for p in FE.glob("**/*.ts*") if ".test." not in p.name and not p.name.endswith(".d.ts")}

# ---- constants per file, with imported constants resolved
CR = re.compile(r"\bconst\s+(\w+)\s*(?::\s*string)?\s*=\s*(?:\"([^\"\n]*)\"|'([^'\n]*)'|`([^`\n]*)`)\s*[;\n,]")
LOCAL = {}
for p, t in allfiles.items():
    d = {}
    for m in CR.finditer(t):
        v = next(g for g in m.groups()[1:] if g is not None)
        if v.startswith("/") or "${" in v: d.setdefault(m.group(1), v)
    LOCAL[p] = d
IMPRE = re.compile(r"import\s*\{([^}]*)\}\s*from\s*[\"'](\.{1,2}/[^\"']+)[\"']")
def find(base):
    for c in (base, base.with_suffix(".ts"), base.with_suffix(".tsx"), base / "index.ts", base / "index.tsx", pathlib.Path(str(base) + ".ts"), pathlib.Path(str(base) + ".tsx")):
        if c in allfiles: return c
FILECONST = {}
for p, t in allfiles.items():
    d = dict(LOCAL[p])
    for m in IMPRE.finditer(t):
        tgt = find((p.parent / m.group(2)).resolve())
        if not tgt: continue
        for nm in m.group(1).split(","):
            nm = nm.strip().split(" as "); src, alias = nm[0].strip(), nm[-1].strip()
            if src in LOCAL.get(tgt, {}) and alias not in d: d[alias] = LOCAL[tgt][src]
    FILECONST[p] = d
def resolve(v, d, depth=0):
    if depth > 4: return v
    return re.sub(r"\$\{(\w+)\}", lambda k: resolve(d[k.group(1)], d, depth + 1) if k.group(1) in d and d[k.group(1)].startswith(("/", "${")) else k.group(0), v)
LIT = re.compile(r"`([^`]*)`|\"([^\"\n]*)\"|'([^'\n]*)'")
def scan(text, d):
    out = set()
    for m in LIT.finditer(text):
        v = next(g for g in m.groups() if g is not None)
        if "${" in v: v = resolve(v, d)
        if not v.startswith("/") or len(v) < 4: continue
        if v.startswith("/api/"): v = v[4:]
        if v.startswith("${"): continue
        np_ = norm("/api" + v)
        if np_ not in BYPATH: continue
        pre = text[max(0, m.start() - 90):m.start()]; post = text[m.end():m.end() + 170]; meth = None
        mm = re.match(r"\s*,\s*[\"'](GET|POST|PUT|PATCH|DELETE)[\"']", post)
        if mm: meth = mm.group(1)
        if not meth:
            mm = re.search(r"method:\s*[\"'](\w+)[\"']", post.split(");")[0]); meth = mm.group(1).upper() if mm else None
        if not meth:
            mm = re.search(r"method:\s*[\"'](\w+)[\"'][^;]{0,60}$", pre); meth = mm.group(1).upper() if mm else None
        if not meth and re.search(r"(useGet|useApi|apiFetch|apiFetchBlob|fetch|apiGet|api\.get|\bget)\s*(<[^()]*?>)?\s*\(\s*$", pre): meth = "GET"
        if not meth:
            mm = re.search(r"api\.(post|put|patch|delete)\s*(<[^()]*?>)?\s*\(\s*$", pre); meth = mm.group(1).upper() if mm else None
        out.add((meth, np_))
    return out

hc = json.load(open(root / "docs/a50-hand-calls.json")); reach = set(hc["reachable"])
GENERATED_FILE = re.compile(r"AdminA4[2-6]Console|^pages/workspace/|^components/workspace/|^components/feature/|^pages/features/|OpsConsole\.tsx$")
hand_files, con_files = [], []
for p in allfiles:
    rel = str(p.relative_to(FE))
    if rel.startswith(("lib/features/", "lib/workspace", "lib/ops-configs/")): continue
    if re.search(r"AdminA4[2-6]Console", rel): con_files.append(rel); continue
    if GENERATED_FILE.search(rel): continue
    if rel in reach: hand_files.append(rel)
H = collections.defaultdict(set); Hany = collections.defaultdict(set)
for p, t in allfiles.items():
    rel = str(p.relative_to(FE))
    if rel not in hand_files: continue
    for meth, np_ in scan(t, FILECONST[p]): (H[(meth, np_)] if meth else Hany[np_]).add(rel)
for k, fs in hc["wired"].items():
    m, pth = k.split(" ", 1); fs2 = [f for f in fs if not GENERATED_FILE.search(f)]
    if fs2: H[(m, pth)].update(fs2)
exact = set(H)
for np_, fs in Hany.items():
    for m in BYPATH[np_]:
        if (m, np_) not in exact: H[("?" + m, np_)].update(fs)
C = set()
for rel in con_files:
    for meth, np_ in scan((FE / rel).read_text(errors="replace"), FILECONST[FE / rel]):
        for m in ([meth] if meth else BYPATH[np_]): C.add((m, np_))
slug_gen, SLUG = {}, collections.defaultdict(set); SPG, SPH = set(), set()
for f in glob.glob(str(FE / "lib/features/*.ts")):
    t = open(f).read(); sm = re.search(r"slug:\s*\"([\w-]+)\"", t)
    if sm: slug_gen[sm.group(1)] = t.startswith("// GENERATED")
for s in specs:
    tgt = SPG if slug_gen.get(s["slug"], True) else SPH
    for p in s["panels"]:
        for ref in p["paths"]:
            m, pth = ref.split(" ", 1); tgt.add((m, norm(pth))); SLUG[(m, norm(pth))].add(s["slug"])
OPS = set()
for f in glob.glob(str(FE / "lib/ops-configs/*.ts")):
    t = open(f).read(); bases = [(m.start(), m.group(1)) for m in re.finditer(r"base:\s*\"([^\"]*)\"", t)]
    for m in re.finditer(r"method:\s*\"(\w+)\"\s*,\s*path:\s*\"([^\"]*)\"|path:\s*\"([^\"]*)\"\s*,\s*method:\s*\"(\w+)\"", t):
        b = [bb for pos, bb in bases if pos < m.start()]
        OPS.add((m.group(1) or m.group(4), norm("/api" + (b[-1] if b else "") + (m.group(2) or m.group(3)))))
WS = set()
for f in glob.glob(str(FE / "lib/workspace/*.ts")):
    for m in re.finditer(r"\"m\":\"(\w+)\",\"p\":\"([^\"]+)\"", open(f).read()): WS.add((m.group(1), norm(m.group(2))))

def hand_of(e):
    k = (e["method"], norm(e["path"]))
    if k in H: return sorted(H[k]), "exact"
    if ("?" + k[0], k[1]) in H: return sorted(H[("?" + k[0], k[1])]), "path only"
    return [], ""
def gen_of(e):
    k = (e["method"], norm(e["path"])); out = []
    if k in SPH or k in SPG: out.append("designed page f/" + "|".join(sorted(SLUG.get(k, ())))[:60])
    if k in OPS: out.append("ops form")
    if k in C: out.append("A42-A46 console")
    if k in WS: out.append("workspace")
    return out

# ---- register rows (LMS codes from the verified checklist) and other routes (grouped by router file)
vw = openpyxl.load_workbook(root / "docs/MEASUR_LMS_Master_Checklist_verified.xlsx")["Checklist"]
lms = [(r[1], r[2], r[4], r[12], r[14]) for r in vw.iter_rows(min_row=2, values_only=True) if r[1]]  # code, feature, module, A48 frontend, A48 evidence
wsmap = json.load(open(root / "docs/workspace-map.json"))
by = collections.defaultdict(list); other = collections.defaultdict(list); seen = set(); routes = []
for e in gap["endpoints"]:
    k = (e["method"], e["path"])
    if k in bo or k in seen: continue
    seen.add(k); routes.append(e)
    if e["codes"]:
        for c in e["codes"]: by[c].append(e)
    else: other[e["file"]].append(e)
def rollup(eps):
    hs = [(e, *hand_of(e)) for e in eps]; nh = sum(1 for _, f, _ in hs if f); n = len(eps)
    files = sorted({f for _, fl, _ in hs for f in fl}); gen = sorted({g.split(" f/")[0] if g.startswith("designed") else g for e in eps if not hand_of(e)[0] for g in gen_of(e)})
    slugs = sorted({s for e in eps if not hand_of(e)[0] for s in SLUG.get((e["method"], norm(e["path"])), ())})
    status = "Done" if nh == n else "Partial" if nh else "Unbuilt"
    weak = any(w == "path only" for _, f, w in hs if f)
    return n, nh, status, files, gen, slugs, weak
def portals(code, eps):
    w = wsmap.get(code, {}).get("portals")
    if w: return "/".join(w)
    return "admin/trainer" if any("STUDENT" not in e["roles"] for e in eps) else "student"
features = []
for code, feat, mod, a48, ev in lms:
    eps = by.get(code, [])
    if eps:
        n, nh, st, files, gen, slugs, weak = rollup(eps)
        features.append(dict(code=code, feat=feat, mod=mod, scope="LMS register", n=n, nh=nh, st=st, evid="Route call" + (" (some path-only)" if weak else ""), files=files, gen=gen, slugs=slugs, por=portals(code, eps)))
    elif a48 == "No screen needed": continue
    else: features.append(dict(code=code, feat=feat, mod=mod, scope="LMS register", n=0, nh=0, st="Done", evid="Text match (rule inside a routed hand-built page; weaker)", files=[], gen=[], slugs=[], por=""))
for f, eps in sorted(other.items()):
    n, nh, st, files, gen, slugs, weak = rollup(eps)
    features.append(dict(code="OTH-" + f, feat=f"Routes of /api/{f} that are not tied to a register row", mod="Other routes: " + f, scope="Other routes (not on the LMS register)", n=n, nh=nh, st=st,
                         evid="Route call" + (" (some path-only)" if weak else ""), files=files, gen=gen, slugs=slugs, por=portals("", eps)))

# ---- previous manual columns
prev_f, prev_r = {}, {}
if OUT.exists():
    old = openpyxl.load_workbook(OUT)
    if "Features" in old.sheetnames:
        for r in old["Features"].iter_rows(min_row=2, values_only=True):
            if r[1]: prev_f[r[1]] = dict(st=r[9], ov=r[14], batch=r[15], note=r[16])
    if "Routes" in old.sheetnames:
        for r in old["Routes"].iter_rows(min_row=2, values_only=True):
            if r[1]: prev_r[(r[1], r[2])] = dict(st=r[6], note=r[10])

wb = openpyxl.Workbook(); F = "Arial"
HEAD = PatternFill("solid", fgColor="1F3864"); hfont = Font(name=F, bold=True, color="FFFFFF", size=10); base = Font(name=F, size=10)
BLUE = PatternFill("solid", bgColor="2F75B5", fgColor="2F75B5"); YEL = PatternFill("solid", bgColor="FFD966", fgColor="FFD966")
def header(ws, cols, widths):
    ws.append(cols)
    for i, c in enumerate(ws[1], 1): c.font = hfont; c.fill = HEAD; c.alignment = Alignment(wrap_text=True, vertical="center"); ws.column_dimensions[get_column_letter(i)].width = widths[i - 1]
    ws.freeze_panes = "D2"; ws.row_dimensions[1].height = 30
def boxes(ws, last, statuscol):
    rng = f"A2:A{last}"
    ws.conditional_formatting.add(rng, FormulaRule(formula=[f'${statuscol}2="Done"'], fill=BLUE, font=Font(color="2F75B5")))
    ws.conditional_formatting.add(rng, FormulaRule(formula=[f'${statuscol}2="Partial"'], fill=YEL, font=Font(color="FFD966")))

# Read me
rm = wb.active; rm.title = "Read me"
lines = [
 "MAU Business College frontend register: which backend features have a hand-built screen",
 "",
 "Box colours: BLUE = Done (every route is on a hand-built screen). YELLOW = Partial (some routes hand-built, the rest only on a generated form). BLANK = Unbuilt (only generated forms).",
 "The Box cell colours itself from the Status column (conditional formatting), so changing Status changes the box.",
 "Hand-built = a routed page/component written by hand, not lib/features specs, ops-configs, A43-A46 consoles, the A47 workspace or the generic feature panels.",
 "Scope: every user-facing backend route in the repo. 'LMS register' rows are the 2,010 master-checklist codes that have routes or a rule inside a screen; 'Other routes' (OTH-*) are routes with no register code, grouped by router file.",
 "Not listed as work: rows that need no screen (server rules, webhooks, callbacks) are on the 'Not needed' sheet.",
 "",
 "How to mark a row done: build the screen, then run   python3 scripts/fe-register.py --batch <id>   (re-reads the code, recomputes every Status, fills 'Built in batch', keeps Override and Notes).",
 "If the scanner cannot see a real screen (a path assembled at run time), type Done / Partial in the Override column with the file in Notes; Override wins over the computed status.",
 "Sheets: Summary (formulas over Features) | Features (one row per feature) | Routes (one row per backend route) | Build queue (router files ordered by remaining generated-only routes) | Not needed.",
 "",
 "Limits: static check only; nothing was clicked through or run against a backend. 'Done' means a routed hand-built page calls the route; it does not mean the screen is correct or tested.",
 "Rows with Evidence type 'Text match' have no route of their own; they were accepted earlier because a routed hand-built page contains the feature's key terms. Treat them as weaker.",
 "Generated pages are not removed by this register: a Done row can still also be reachable through its generated page.",
]
for l in lines: rm.append([l])
rm.column_dimensions["A"].width = 150; rm["A1"].font = Font(name=F, bold=True, size=14)
for r in rm.iter_rows(min_row=2):
    r[0].font = base; r[0].alignment = Alignment(wrap_text=True)

# Features
ws = wb.create_sheet("Features")
header(ws, ["Box", "Code", "Feature", "Module", "Scope", "Routes", "Hand-built routes", "Generated-only routes", "% hand-built", "Status", "Evidence type", "Hand-built screens (files)", "Generated today via", "Portal(s) (hint)", "Override", "Built in batch", "Notes"],
       [8, 14, 46, 36, 18, 8, 10, 11, 10, 10, 24, 52, 40, 14, 10, 12, 40])
improved = 0; rank = {"Unbuilt": 0, "Partial": 1, "Done": 2}
for i, f in enumerate(features, 2):
    p = prev_f.get(f["code"], {}); ov = p.get("ov") if p.get("ov") in ("Done", "Partial", "Unbuilt") else None
    st = ov or f["st"]; batch = p.get("batch")
    if not batch and args.batch and p.get("st") and rank[st] > rank.get(p["st"], 0): batch = args.batch; improved += 1
    ws.append([f'=IF(J{i}="Done","BLUE",IF(J{i}="Partial","YELLOW",""))', f["code"], f["feat"], f["mod"], f["scope"], f["n"], f["nh"], f["n"] - f["nh"], f'=IF(F{i}=0,"",G{i}/F{i})', st, f["evid"],
               "; ".join(f["files"][:3]) + (f" (+{len(f['files']) - 3})" if len(f["files"]) > 3 else ""), "; ".join(f["gen"]) + ((" | f/" + ",".join(f["slugs"][:3])) if f["slugs"] else ""), f["por"], ov, batch, p.get("note")])
last = ws.max_row; boxes(ws, last, "J")
for r in ws.iter_rows(min_row=2):
    for c in r: c.font = base
    r[8].number_format = "0%"
ws.auto_filter.ref = f"A1:Q{last}"
from openpyxl.worksheet.datavalidation import DataValidation
dv = DataValidation(type="list", formula1='"Done,Partial,Unbuilt"', allow_blank=True); ws.add_data_validation(dv); dv.add(f"O2:O{last}")

# Routes
wr = wb.create_sheet("Routes")
header(wr, ["Box", "Method", "Path", "Router file", "Register codes", "Roles (as written in router)", "Status", "Hand-built screen(s)", "Generated today via", "Match", "Notes"], [8, 8, 58, 20, 18, 22, 10, 56, 40, 10, 30])
for i, e in enumerate(sorted(routes, key=lambda x: (x["file"], x["path"], x["method"])), 2):
    fl, how = hand_of(e); st = "Done" if fl else "Unbuilt"
    wr.append([f'=IF(G{i}="Done","BLUE",IF(G{i}="Partial","YELLOW",""))', e["method"], e["path"], e["file"], ", ".join(e["codes"][:4]), e["roles"], st, "; ".join(fl[:2]), "; ".join(gen_of(e)), how, prev_r.get((e["method"], e["path"]), {}).get("note")])
lastr = wr.max_row; boxes(wr, lastr, "G"); wr.auto_filter.ref = f"A1:K{lastr}"
for r in wr.iter_rows(min_row=2):
    for c in r: c.font = base

# Build queue
wq = wb.create_sheet("Build queue")
header(wq, ["Priority", "Router file", "Features", "Routes", "Hand-built", "Remaining (generated-only)", "Suggested desk (from register module)", "Portal(s)", "Generated pages to replace", "Example codes"], [8, 22, 9, 8, 10, 12, 52, 14, 40, 50])
grp = collections.defaultdict(lambda: dict(n=0, nh=0, feats=set(), mods=collections.Counter(), slugs=set(), por=collections.Counter()))
modof = {f["code"]: f["mod"] for f in features}
for e in routes:
    g = grp[e["file"]]; g["n"] += 1
    if hand_of(e)[0]: g["nh"] += 1
    else: g["slugs"].update(SLUG.get((e["method"], norm(e["path"])), ()))
    for c in e["codes"]:
        g["feats"].add(c); g["mods"][re.sub(r"^\w+:\s*\w+:\s*|^\w+:\s*", "", modof.get(c, ""))] += 1
    if not e["codes"]: g["mods"]["Other routes: " + e["file"]] += 1
    g["por"]["student" if "STUDENT" in e["roles"] else "admin/trainer"] += 1
queue = sorted(((f, g) for f, g in grp.items() if g["n"] - g["nh"] > 0), key=lambda kv: -(kv[1]["n"] - kv[1]["nh"]))
for i, (f, g) in enumerate(queue, 1):
    wq.append([i, f, len(g["feats"]), g["n"], g["nh"], g["n"] - g["nh"], (g["mods"].most_common(1) or [("", 0)])[0][0], "/".join(sorted(k for k in g["por"])), ", ".join(sorted(g["slugs"])[:5]), ", ".join(sorted(g["feats"])[:8])])
for r in wq.iter_rows(min_row=2):
    for c in r: c.font = base
wq.auto_filter.ref = f"A1:J{wq.max_row}"

# Not needed
wn = wb.create_sheet("Not needed")
header(wn, ["Kind", "Code / method", "Feature / path", "Reason"], [18, 18, 70, 80])
for r in vw.iter_rows(min_row=2, values_only=True):
    if r[1] and r[12] == "No screen needed" and r[1] not in by: wn.append(["Register row", r[1], r[2], r[14] or "server-side or platform design; no student, trainer or admin action exists"])
for b in bo_list: wn.append(["Backend-only route", b["method"], b["path"], b["why"]])
for r in wn.iter_rows(min_row=2):
    for c in r: c.font = base

# Summary (formulas over Features)
sm = wb.create_sheet("Summary", 1)
sm.append(["Frontend register summary (formulas over the Features sheet)"]); sm["A1"].font = Font(name=F, bold=True, size=13)
sm.append([]); sm.append(["Measure", "Count", "Share of features"])
for c in sm[3]: c.font = hfont; c.fill = HEAD
n = last
sm.append(["Features in register", f"=COUNTA(Features!B2:B{n})", ""])
for lab, key in (("Done (blue)", "Done"), ("Partial (yellow)", "Partial"), ("Unbuilt (blank)", "Unbuilt")):
    r = sm.max_row + 1; sm.append([lab, f'=COUNTIF(Features!J2:J{n},"{key}")', f"=B{r}/$B$4"])
sm.append(["Backend routes in scope", f"=COUNTA(Routes!C2:C{lastr})", ""]); r0 = sm.max_row
sm.append(["Routes on a hand-built screen", f'=COUNTIF(Routes!G2:G{lastr},"Done")', f"=B{sm.max_row + 1}/$B${r0}"])
sm.append(["Routes only on a generated form", f'=COUNTIF(Routes!G2:G{lastr},"Unbuilt")', f"=B{sm.max_row + 1}/$B${r0}"])
sm.append([]); sm.append(["Module / group", "Features", "Done", "Partial", "Unbuilt", "% Done"])
for c in sm[sm.max_row]: c.font = hfont; c.fill = HEAD
mods = sorted({(f["mod"].split(":")[0] if f["scope"] == "LMS register" else "OTH") for f in features})
for m in mods:
    r = sm.max_row + 1; key = m if m != "OTH" else "OTH-"
    col = "D" if m != "OTH" else "B"; crit = f'"{m}: *"' if m != "OTH" else '"OTH-*"'
    sm.append([m, f"=COUNTIF(Features!{col}2:{col}{n},{crit})", f'=COUNTIFS(Features!{col}2:{col}{n},{crit},Features!J2:J{n},"Done")', f'=COUNTIFS(Features!{col}2:{col}{n},{crit},Features!J2:J{n},"Partial")', f'=COUNTIFS(Features!{col}2:{col}{n},{crit},Features!J2:J{n},"Unbuilt")', f'=IF(B{r}=0,"",C{r}/B{r})'])
for r in sm.iter_rows(min_row=4):
    for c in r:
        if c.font != hfont and not c.font.bold: c.font = base
    if isinstance(r[2].value, str) and r[2].value.startswith("=B") or (len(r) > 5 and str(r[5].value).startswith("=IF")): pass
for r in sm.iter_rows(min_row=5, max_row=8):
    r[2].number_format = "0%"
for r in sm.iter_rows(min_row=9, max_row=11): r[2].number_format = "0%"
for r in sm.iter_rows(min_row=13): r[5].number_format = "0%"
for col, w in zip("ABCDEF", (44, 12, 12, 12, 12, 10)): sm.column_dimensions[col].width = w
wb.save(OUT)
cnt = collections.Counter(prev_f.get(f["code"], {}).get("ov") or f["st"] for f in features)
print(f"wrote {OUT.relative_to(root)}: {len(features)} features {dict(cnt)}; {len(routes)} routes; {len(queue)} router files still have generated-only routes; {improved} rows improved this run")
