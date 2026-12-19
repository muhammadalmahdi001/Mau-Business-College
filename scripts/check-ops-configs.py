#!/usr/bin/env python3
"""A33 guard: every action in frontend/src/lib/ops-configs/*.ts must hit a real route (path + method) in docs/openapi.json, with :params matching {params}.
OpsConsole builds URLs at run time so check-ui-api.py cannot see them; this reads the config literals instead."""
import json, re, glob, sys
root = __file__.rsplit("/scripts/", 1)[0]
spec = json.load(open(f"{root}/docs/openapi.json"))["paths"]
ops = {}
for p, v in spec.items():
    for m in v: ops.setdefault(re.sub(r"\{[^}]+\}", "{}", p).removeprefix("/api"), set()).add(m.upper())
bad, n = [], 0
for f in glob.glob(f"{root}/frontend/src/lib/ops-configs/*.ts"):
    s = open(f).read()
    for cfg in re.finditer(r'base:\s*"([^"]+)"', s):
        base = cfg.group(1)
        end = s.find("base:", cfg.end()); body = s[cfg.end(): end if end > 0 else len(s)]
        for a in re.finditer(r'method:\s*"(GET|POST|PUT|DELETE)",\s*path:\s*"([^"]*)"', body):
            n += 1; meth, path = a.groups()
            key = re.sub(r":\w+", "{}", base + path)
            if key not in ops: bad.append((f.split("/")[-1], meth, base + path, "no such route"))
            elif meth not in ops[key]: bad.append((f.split("/")[-1], meth, base + path, f"server has {sorted(ops[key])}"))
for b in bad: print(*b)
print(f"{n} ops-config action(s) checked, {len(bad)} mismatch(es)"); sys.exit(1 if bad else 0)
