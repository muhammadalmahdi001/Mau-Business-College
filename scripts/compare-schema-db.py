#!/usr/bin/env python3
"""A44 — compares every Prisma model with the tables and columns that exist in a migrated PostgreSQL database.
Usage: python3 scripts/compare-schema-db.py DBNAME   (run as a user that can psql, e.g. via `su postgres -c`; see scripts/check-db-chain.sh)"""
import re, subprocess, sys, collections
db_name = sys.argv[1] if len(sys.argv) > 1 else "a44test"
schema = open("backend/prisma/schema.prisma").read()
enums = set(re.findall(r"^enum (\w+)", schema, re.M)); scalars = {"String", "Int", "Float", "Boolean", "DateTime", "Json", "BigInt", "Decimal", "Bytes"}
models = {}
for m in re.finditer(r"^model (\w+) \{\n(.*?)^\}", schema, re.S | re.M):
    cols, table = set(), m.group(1)
    for ln in m.group(2).split("\n"):
        mm = re.search(r'@@map\("(\w+)"\)', ln)
        if mm: table = mm.group(1)
        ln = ln.split("//")[0].strip()
        if not ln or ln.startswith("@@"): continue
        p = ln.split()
        if len(p) < 2: continue
        t = p[1].rstrip("?").replace("[]", "")
        if t in scalars or t in enums: cols.add(p[0])
    models[table] = cols
out = subprocess.run(["psql", "-d", db_name, "-tAF|", "-c", "select table_name, column_name from information_schema.columns where table_schema='public'"], capture_output=True, text=True).stdout
db = collections.defaultdict(set)
for l in out.splitlines():
    t, c = l.split("|"); db[t].add(c)
miss_t = [m for m in models if m not in db]; miss_c = {m: sorted(c - db[m]) for m, c in models.items() if m in db and c - db[m]}
extra = [t for t in db if t not in models and not t.startswith("_")]
print(f"models {len(models)}; tables missing from DB: {len(miss_t)} {miss_t[:10]}; tables with missing columns: {len(miss_c)} {dict(list(miss_c.items())[:5])}; DB tables not in schema: {len(extra)} {extra[:10]}")
sys.exit(1 if miss_t or miss_c else 0)
