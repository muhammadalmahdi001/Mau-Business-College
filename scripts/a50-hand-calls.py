#!/usr/bin/env python3
"""A50: precise map of frontend API calls -> backend routes, for hand-built pages only.
  python3 scripts/lms-ui-gap.py && python3 scripts/a50-hand-calls.py   (writes docs/a50-hand-calls.json)
Unlike A47's prefix test, a route counts as called only when (1) a call expression (apiFetch / apiFetchBlob / fetch / api.*) names the path with the SAME method, after
resolving `const X = "/..."` prefixes declared in the same file, and (2) the file is reachable from a <Route> in App.tsx by following relative imports (so dead components do not count)."""
import re, json, glob, pathlib, collections
root = pathlib.Path(__file__).resolve().parent.parent
FE = root / "frontend/src"
norm = lambda p: re.sub(r"(:\w+|\{\w+\}|\$\{[^}]+\})", ":p", p.split("?")[0]).rstrip("/")
gap = json.load(open(root / "docs/ui-gap.json"))
EP = collections.defaultdict(list)
for e in gap["endpoints"]: EP[(e["method"], norm(e["path"]))].append(e)
files = {}
for f in glob.glob(str(FE / "**/*.ts*"), recursive=True):
    p = pathlib.Path(f)
    if re.search(r"/lib/(features|workspace|ops-configs)/|\.test\.|\.d\.ts", f): continue
    files[p.resolve()] = p.read_text(errors="replace")
# import graph from App.tsx
IMP = re.compile(r"""(?:from|import)\s*\(?\s*["'](\.{1,2}/[^"']+)["']""")
def resolve(src, spec):
    base = (src.parent / spec).resolve()
    for c in (base, base.with_suffix(".ts"), base.with_suffix(".tsx"), base / "index.ts", base / "index.tsx", pathlib.Path(str(base) + ".ts"), pathlib.Path(str(base) + ".tsx")):
        if c in files: return c
    return None
app = (FE / "App.tsx").resolve(); seen = {app}; stack = [app]
while stack:
    f = stack.pop()
    for m in IMP.finditer(files[f]):
        t = resolve(f, m.group(1))
        if t and t not in seen: seen.add(t); stack.append(t)
CALL = re.compile(r"\b(apiFetchBlob|apiFetch|fetch|apiGet|apiPost|apiSend|api\.(?:get|post|put|patch|delete))\s*(?:<[^()]*?>)?\s*\(\s*(`[^`]*`|\"[^\"]*\"|'[^']*'|[A-Za-z_][\w.]*(?:\s*\+\s*(?:`[^`]*`|\"[^\"]*\"))?)", re.S)
calls = collections.defaultdict(set)   # (method, path) -> files
unres = 0
for f, t in files.items():
    consts = {m.group(1): m.group(2) for m in re.finditer(r"\bconst\s+(\w+)\s*(?::\s*string)?\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|`([^`]*)`)", t) for _ in [0]} if False else {}
    for m in re.finditer(r"\bconst\s+(\w+)\s*(?::\s*string)?\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|`([^`]*)`)\s*;", t):
        consts[m.group(1)] = next(g for g in m.groups()[1:] if g is not None)
    rel = str(f.relative_to(FE.resolve()))
    for m in CALL.finditer(t):
        fn, arg = m.group(1), m.group(2)
        if arg[0] in "`\"'":
            path = arg[1:-1]
            path = re.sub(r"\$\{(\w+)\}", lambda k: consts.get(k.group(1), "${" + k.group(1) + "}") if re.match(r"(/|https?:)", consts.get(k.group(1), "")) or k.group(1).isupper() else "${" + k.group(1) + "}", path)
            path = re.sub(r"\$\{(\w+)\}", lambda k: consts.get(k.group(1), k.group(0)), path) if path.startswith("${") else path
        else:
            path = consts.get(arg.split()[0], None)
            if path is None: unres += 1; continue
        path = path.replace("/api/", "/", 1) if path.startswith("/api/") else path
        if not path.startswith("/"): continue
        # method: look at the call's remaining text up to the matching close
        j = m.end(); seg = t[j:j + 400]
        mm = re.search(r"method:\s*[\"'](\w+)[\"']", seg.split(");")[0][:300]) if True else None
        method = (mm.group(1).upper() if mm else None)
        if fn.startswith("api."): method = fn.split(".")[1].upper()
        if method is None: method = "GET"
        calls[(method, norm("/api" + path))].add(rel)
hand = {}
for (m, p), fs in calls.items():
    reach = sorted(x for x in fs if (FE.resolve() / x) in seen)
    if reach and (m, p) in EP: hand[f"{m} {p}"] = reach
json.dump({"calls": len(calls), "unresolved": unres, "reachable_files": len(seen), "wired": hand, "reachable": sorted(str(x.relative_to(FE.resolve())) for x in seen)}, open(root / "docs/a50-hand-calls.json", "w"), indent=1)
tot = len(EP); print(f"call shapes {len(calls)} (unresolved dynamic {unres}); routed files {len(seen)}; backend routes {tot}; hand-called by a routed page {len(hand)}")
