#!/usr/bin/env python3
"""A34 guard: since tsc can't run without node_modules, this catches the commonest runtime bug — a Prisma call that names a model or a top-level where/data field that is not in the schema (e.g. Course.isPublished, DirectMessage.sender). Scans backend/src/lib/*.ts and routes/registry-*.ts containing the marker 'A34' or 'A35'+. Prints mismatches; exit 1 if any.
Known limits: only top-level keys of where/data/create/update are checked; nested relation filters and select/include are not."""
import re, glob, os, sys
root = os.path.join(os.path.dirname(__file__), "..", "backend")
schema = open(os.path.join(root, "prisma/schema.prisma")).read()
models = {}
for m in re.finditer(r"\nmodel (\w+) \{(.*?)\n\}\n", schema, re.S):
    f = set()
    for l in m.group(2).split("\n"):
        t = l.strip()
        if t and not t.startswith(("//", "@@")) and len(t.split()) >= 2: f.add(t.split()[0])
    models[m.group(1)] = f
low = {k[0].lower() + k[1:]: k for k in models}
OK = {"not", "in", "gte", "lte", "gt", "lt", "contains", "mode", "startsWith", "some", "every", "none", "equals", "OR", "AND", "NOT", "increment", "set", "push", "desc", "asc", "has", "_count", "take", "skip", "select", "include", "where", "orderBy", "data", "by", "having", "create", "update", "cursor", "array_contains"}
files = [f for f in glob.glob(os.path.join(root, "src/lib/*.ts")) + glob.glob(os.path.join(root, "src/routes/registry-*.ts")) if re.search(r"A3[4-9]|A[4-9]\d", open(f).read())]
bad = set()
def split_top(body):
    segs, d, cur, q = [], 0, "", None
    for ch in body:
        if q:
            cur += ch
            if ch == q: q = None
            continue
        if ch in "\"'`": q = ch; cur += ch; continue
        if ch in "{[(": d += 1
        if ch in "}])": d -= 1
        if ch == "," and d == 0: segs.append(cur); cur = ""
        else: cur += ch
    segs.append(cur); return segs
for f in files:
    t = open(f).read()
    for m in re.finditer(r"prisma\.(\w+)\.(\w+)\(", t):
        mod = m.group(1)
        if mod.startswith("$"): continue
        if mod not in low: bad.add((os.path.basename(f), mod, "NO SUCH MODEL")); continue
        i = m.end()
        while i < len(t) and t[i] not in "{)": i += 1
        if i >= len(t) or t[i] != "{": continue
        d, j = 0, i
        while j < len(t):
            if t[j] == "{": d += 1
            elif t[j] == "}":
                d -= 1
                if d == 0: break
            j += 1
        arg = t[i + 1:j]
        for sec in ("where", "data", "create", "update"):
            sm = re.search(r"\b" + sec + r"\s*:\s*\{", arg)
            if not sm: continue
            k, d, e = sm.end(), 1, sm.end()
            while e < len(arg) and d > 0:
                d += (arg[e] == "{") - (arg[e] == "}"); e += 1
            for sg in split_top(arg[k:e - 1]):
                km = re.match(r"\s*(\w+)\s*(?::|,|$)", sg)
                if km and km.group(1) not in models[low[mod]] and km.group(1) not in OK and "_" not in km.group(1) and not km.group(1)[0].isupper():
                    bad.add((os.path.basename(f), low[mod], sec + "." + km.group(1)))
for b in sorted(bad): print("prisma-field:", *b)
print(f"{len(files)} files scanned, {len(bad)} mismatch(es)")
sys.exit(1 if bad else 0)
