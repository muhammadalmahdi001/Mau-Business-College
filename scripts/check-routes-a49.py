#!/usr/bin/env python3
"""A49: route configuration audit. Reports (1) route files never imported or never mounted, (2) a router mounted twice at one base, (3) static paths shadowed by an earlier /:param path in the same router (same method), (4) duplicate method+path inside one router, (5) frontend links/navigations to /student|trainer|admin pages that have no <Route>.
  python3 scripts/check-routes-a49.py   (exit 1 when something is wrong)"""
import re, glob, json, pathlib, collections, sys
root = pathlib.Path(__file__).resolve().parent.parent
idx = (root / "backend/src/index.ts").read_text()
files = {pathlib.Path(f).stem for f in glob.glob(str(root / "backend/src/routes/*.ts"))}
imp = {}
for names, f in re.findall(r'import \{([^}]*)\} from "\./routes/([\w-]+)\.js"', idx):
    for n in names.split(","):
        if n.strip(): imp[n.strip()] = f
mounted = collections.defaultdict(list)
for m in re.finditer(r'app\.use\(\s*"(/api[^"]*)"\s*,([^;]*?)\)\s*;', idx):
    for v in re.findall(r"\b(\w+Router)\b", m.group(2)):
        if v in imp: mounted[imp[v]].append(m.group(1))
bad = 0
unimported = sorted(f for f in files if f not in set(imp.values()) and not f.startswith("a33-") and f not in ("index",))
helper = {f for f in unimported if not re.search(r"export const \w+Router", (root / f"backend/src/routes/{f}.ts").read_text())}
unimported = [f for f in unimported if f not in helper]
unmounted = sorted(n for n in imp if not re.search(r"(app|\w+Router)\.use\([^;]*\b" + n + r"\b", idx))
print("route files never imported:", unimported or "none"); print("imported but never mounted:", unmounted or "none")
bad += len(unimported) + len(unmounted)
dups = {k: v for k, v in mounted.items() if len(v) != len(set(v))}
print("mounted twice at the same base:", dups or "none"); bad += len(dups)
STM = re.compile(r"(?<![\w.])(?:ep\(\s*\w+\s*,\s*\"(\w+)\"\s*,|(\w+)\.(get|post|put|delete|patch)\()\s*(`/[^`]*`|\"/[^\"]*\"|'/[^']*')")
shadow = []; dup = []
for f in sorted(files):
    t = (root / f"backend/src/routes/{f}.ts").read_text(errors="replace")
    seen = {}; byrouter = collections.defaultdict(list)
    for m in STM.finditer(t):
        method = (m.group(1) or m.group(3)).upper(); p = m.group(4)[1:-1]
        router = m.group(2) or (re.match(r"ep\(\s*(\w+)", m.group(0)).group(1))
        byrouter[(router, method)].append(p)
    for (router, method), paths in byrouter.items():
        for i, p in enumerate(paths):
            if paths.count(p) > 1 and paths.index(p) == i: dup.append(f"{f}: {method} {p}")
            parts = p.split("/")
            for q in paths[:i]:
                qp = q.split("/")
                if len(qp) == len(parts) and q != p and all(parts) and all(qp[1:]) and any(x.startswith(":") for x in qp) and all(a == b or a.startswith(":") for a, b in zip(qp, parts)) and not p.count(":") > q.count(":") - 0 * 1:
                    shadow.append(f"{f}: {method} {p} is hidden by the earlier {q}")
print("duplicate method+path in one router:", dup or "none"); print("static path hidden by an earlier :param path:", shadow or "none")
bad += len(dup) + len(shadow)
app = (root / "frontend/src/App.tsx").read_text()
routes = set(re.findall(r'<Route path="([^"]+)"', app))
def has(p):
    for r in routes:
        if r.endswith("*"):
            if p.startswith(r[:-1]): return True
            continue
        rx = "^" + re.sub(r":\w+", "[^/]+", r) + "$"
        if re.match(rx, p): return True
    return False
miss = collections.defaultdict(set)
for f in glob.glob(str(root / "frontend/src/**/*.ts*"), recursive=True):
    if f.endswith(".test.ts") or "ops-configs" in f: continue
    for m in re.finditer(r"[\"'`](/(?:student|trainer|admin)/[a-z0-9\-/]+)[\"'`]", open(f, errors="replace").read()):
        p = m.group(1).rstrip("/")
        if "/f/" in p or p.endswith("/f") or not has(p) and not has(p + "/x"): 
            if not has(p) and not has(p + "/x") and "/f/" not in p: miss[p].add(pathlib.Path(f).name)
print("frontend links with no <Route>:", {k: sorted(v)[:2] for k, v in sorted(miss.items())} or "none"); bad += len(miss)
sys.exit(1 if bad else 0)
