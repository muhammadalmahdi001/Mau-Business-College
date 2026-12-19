#!/usr/bin/env python3
"""A47: maps every register row to its API endpoints and to the frontend; writes docs/ui-gap.json.
  python3 scripts/lms-ui-gap.py
Endpoint = `ep(R, method, path, roles, schema, handler)` or `router.method(path, ...)`, joined across lines. Register codes come from, in order:
a `/* CODE */` marker above it, codes inside the statement, the header line of every service/rules file the handler calls, then the files those import.
'ui' = a frontend source file contains the static path prefix (same crude test as the audit; dynamic URLs can look unused)."""
import re, json, glob, sys, pathlib, openpyxl
root = pathlib.Path(__file__).resolve().parent.parent
idx = (root / "backend/src/index.ts").read_text()
imp = dict(re.findall(r'import \{ (\w+) \} from "\./routes/([\w-]+)\.js"', idx))
mount = {}
for m in re.finditer(r'app\.use\(\s*"(/api/[^"]*)"\s*,([^;]*?)\)\s*;', idx):
    for v in re.findall(r"\b(\w+Router)\b", m.group(2)):
        if imp.get(v): mount.setdefault(imp[v], m.group(1))
CODE = re.compile(r"\b([A-Z]{2,6}\d{3})\b")
def codes_in(s):
    out = []
    for m in re.finditer(r"([A-Z]{2,6})(\d{3})((?:\s*[,/&+-]\s*\d{3})*)", s):
        out.append(m.group(1) + m.group(2))
        out += [m.group(1) + n for n in re.findall(r"\d{3}", m.group(3))]
    return out
HDR = {}
IMPORTS = {}
for f in glob.glob(str(root / "backend/src/lib/*.ts")):
    t = open(f, errors="replace").read(); st = pathlib.Path(f).stem
    HDR[st] = codes_in("\n".join(t.splitlines()[:2]))
    IMPORTS[st] = re.findall(r'from "\./([\w.-]+?)(?:\.js)?"', t)
rows = {}
wb = openpyxl.load_workbook(root / "docs/MEASUR_LMS_Master_Checklist_verified.xlsx")
for r in wb["Checklist"].iter_rows(min_row=2, values_only=True):
    if r[1]: rows[r[1]] = {"feature": r[2], "module": r[4], "verified": r[7]}
def stmts(text):
    for m in re.finditer(r"(?<![\w.])(?:ep|\w+\.(?:get|post|put|delete|patch))\(", text):
        i = m.end(); d = 1; q = None
        while i < len(text) and d:
            c = text[i]
            if q:
                if c == "\\": i += 1
                elif c == q: q = None
            elif c in "\"'`": q = c
            elif c == "(": d += 1
            elif c == ")": d -= 1
            i += 1
        yield m.start(), text[m.start():i]
eps = []
for f in sorted(glob.glob(str(root / "backend/src/routes/*.ts"))):
    name = pathlib.Path(f).stem; base = mount.get(name)
    if not base: continue
    text = open(f, errors="replace").read()
    names = {}
    for m in re.finditer(r'import (?:\* as (\w+)|\{([^}]*)\}) from "\.\./lib/([\w.-]+?)(?:\.js)?"', text):
        for n in ([m.group(1)] if m.group(1) else [x.strip().split(" as ")[-1] for x in m.group(2).split(",") if x.strip()]): names[n] = m.group(3)
    for pos, st in stmts(text):
        h = re.match(r"(?:ep\(\s*\w+\s*,\s*\"(\w+)\"\s*,|\w+\.(\w+)\()\s*(`/[^`]*`|\"/[^\"]*\"|'/[^']*')", st)
        if not h: continue
        method, path = (h.group(1) or h.group(2)).upper(), h.group(3)[1:-1]
        before = text[max(0, pos - 400):pos]
        mk = list(re.finditer(r"/\*([^*]*)\*/|//([^\n]*)\n\s*$", before))
        near = codes_in(mk[-1].group(0)) if mk and len(before) - mk[-1].end() < 4 else []
        if not near:  # nearest marker line above, among the last 3 lines
            for ln in reversed(before.splitlines()[-3:]):
                if ln.strip().startswith(("/*", "//")) and codes_in(ln): near = codes_in(ln); break
        own = codes_in(re.sub(r"\"[^\"]*\"|`[^`]*`", "", st.split("=>")[0])) if False else []
        called = {names[n] for n in re.findall(r"\b(\w+)\b(?:\.\w+)?\(", st.split("=>", 1)[-1]) if n in names}
        called |= {names[n] for n in re.findall(r"\b(\w+)\.\w+", st) if n in names}
        svc = []
        for c in called: svc += HDR.get(c, [])
        if not (near or svc):
            for c in called:
                for c2 in IMPORTS.get(c, []): svc += HDR.get(c2, [])
        codes = list(dict.fromkeys(near or svc))
        rest = st[h.end():]
        rm = re.match(r"\s*,\s*(\[[^\]]*\]|[\w.]+)", rest)
        eps.append({"file": name, "method": method, "path": base + re.sub(r"\$\{[^}]+\}", ":x", path), "roles": rm.group(1) if rm else "", "codes": codes, "svc": sorted(called)})
GENERATED = ("/lib/workspace/", "/lib/workspace-index", "/pages/workspace/", "/components/workspace/")  # the A47 catalogue lists every path; it must not count as a hand-built page
src = "\n".join(open(f, errors="replace").read() for f in glob.glob(str(root / "frontend/src/**/*.ts*"), recursive=True) if not any(g in f for g in GENERATED))
src = src.replace("\\/", "/")
for e in eps:
    pre = re.split(r"/:", e["path"])[0].rstrip("/")
    e["ui"] = pre in src or pre.removeprefix("/api") in src
(root / "docs/ui-gap.json").write_text(json.dumps({"rows": rows, "endpoints": eps}))
byrow = {}
for e in eps:
    for c in e["codes"]: byrow.setdefault(c, []).append(e)
cov = [c for c in rows if c in byrow]
nui = [c for c in cov if not any(e["ui"] for e in byrow[c])]
print(f"endpoints {len(eps)}, no UI {sum(not e['ui'] for e in eps)}, no code {sum(not e['codes'] for e in eps)}; rows {len(rows)}, with endpoints {len(cov)}, endpoints but NO UI {len(nui)}, no endpoints {len(rows)-len(cov)}")
