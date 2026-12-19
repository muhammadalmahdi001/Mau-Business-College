#!/usr/bin/env python3
"""A50: cross-router shadowing. A49 checked one router at a time; two routers mounted on the same base (e.g. /api/exams) can also hide each other.
Takes every route in docs/ui-gap.json in real match order (order of app.use in backend/src/index.ts, then order inside the file) and reports a later route that an earlier route of the same method would answer first
(earlier path has a :param where the later one has a fixed word, all other segments equal or params).   python3 scripts/lms-ui-gap.py && python3 scripts/check-routes-a50.py"""
import re, json, pathlib, collections, sys
root = pathlib.Path(__file__).resolve().parent.parent
idx = (root / "backend/src/index.ts").read_text()
imp = dict(re.findall(r'import \{ (\w+) \} from "\./routes/([\w-]+)\.js"', idx))
order = []
for m in re.finditer(r'app\.use\(\s*"(/api/[^"]*)"\s*,([^;]*?)\)\s*;', idx):
    for v in re.findall(r"\b(\w+Router)\b", m.group(2)):
        if imp.get(v) and imp[v] not in order: order.append(imp[v])
rank = {f: i for i, f in enumerate(order)}
eps = json.load(open(root / "docs/ui-gap.json"))["endpoints"]
by = collections.defaultdict(list)
for pos, e in enumerate(eps): by[e["method"]].append((rank.get(e["file"], 9999), pos, e))
hits = []
for method, lst in by.items():
    lst.sort(key=lambda t: (t[0], t[1]))
    for j, (_, _, b) in enumerate(lst):
        bp = b["path"].rstrip("/").split("/")
        for _, _, a in lst[:j]:
            ap = a["path"].rstrip("/").split("/")
            if len(ap) != len(bp) or a["path"] == b["path"] or ":x" in ap: continue   # ":x" = a ${template} the route file fills from a list of fixed names, not a real parameter
            if any(x.startswith(":") for x in ap) and any(not y.startswith(":") for x, y in zip(ap, bp) if x.startswith(":")) and all(x == y or x.startswith(":") for x, y in zip(ap, bp)) and not all(x == y or y.startswith(":") for x, y in zip(ap, bp)):
                hits.append(f"{method} {a['path']} ({a['file']}) answers first, hiding {b['path']} ({b['file']})"); break
print(f"routes {len(eps)}; shadowed across or within routers: {len(hits)}")
for h in hits: print(" ", h)
sys.exit(1 if hits else 0)
