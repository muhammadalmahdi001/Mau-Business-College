#!/usr/bin/env python3
"""Trap 6 guard (A22): every literal apiFetch("/path") in the frontend must exist in docs/openapi.json with that HTTP method.
Dynamic suffixes (`${qs}`, `${path}`) are skipped because they cannot be resolved statically.
  python3 scripts/check-ui-api.py [fragment]    # optional filename fragment filter
Exit code 1 if a literal call has no matching server route."""
import json, re, glob, sys
root = __file__.rsplit("/scripts/", 1)[0]
spec = json.load(open(f"{root}/docs/openapi.json"))["paths"]
norm = lambda p: re.sub(r"\{[^}]+\}", "{}", p)
ops = {}
for p, v in spec.items():
    for m in v: ops.setdefault(norm(p).lstrip("/").removeprefix("api/"), set()).add(m.upper())
want = sys.argv[1] if len(sys.argv) > 1 else ""
bad = []
for f in glob.glob(f"{root}/frontend/src/**/*.tsx", recursive=True):
    if want not in f: continue
    s = open(f, errors="replace").read()
    for m in re.finditer(r'apiFetch(?:<[^>]*(?:<[^>]*>[^>]*)*>)?\(\s*([`"\'])(/[^`"\']*)\1\s*(?:,\s*\{([^}]*)\})?', s):
        raw, opts = m.group(2), m.group(3) or ""
        if re.search(r"[^/]\$\{", raw) or raw.endswith("}") and not raw.endswith("/}") and "${" in raw.split("/")[-1] and not raw.split("/")[-1].startswith("${"): continue
        if re.search(r"/\$\{[^}]+\}$", raw) and raw.count("${") > 1: continue  # trailing action variable, e.g. /x/${id}/${action}
        meth = (re.search(r'method:\s*["\'](\w+)', opts) or [None, "GET"])[1].upper()
        key = re.sub(r"\$\{[^}]+\}", "{}", raw.split("?")[0]).lstrip("/")
        if key not in ops: bad.append((f.split("/")[-1], meth, raw, "no such route"))
        elif meth not in ops[key]: bad.append((f.split("/")[-1], meth, raw, f"server has {sorted(ops[key])}"))
for b in bad: print(*b)
print(f"{len(bad)} mismatch(es)"); sys.exit(1 if bad else 0)
