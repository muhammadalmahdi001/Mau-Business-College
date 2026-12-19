#!/usr/bin/env python3
"""Batch B4 schema assembly. For every backend/prisma/fragments/b4-<area>.prisma:
  1. append it to prisma/schema.prisma under a `// --- b4-<area> ---` marker (once);
  2. regenerate prisma/fragments/b4-<area>.sql with scripts/b2-prisma-to-sql.py;
then write migrations/20270801090000_b4_portal_extension/migration.sql = all b4 SQL + fragments/b4-alter.sql (ALTERs on older tables).
Idempotent. Run from the repo root: python3 scripts/b4-assemble.py"""
import glob, os, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PR = os.path.join(ROOT, "backend", "prisma")
schema_p = os.path.join(PR, "schema.prisma")
schema = open(schema_p, encoding="utf-8").read()
sqls = []
for f in sorted(glob.glob(os.path.join(PR, "fragments", "b4-*.prisma"))):
    area = os.path.basename(f)[3:-8]
    frag = open(f, encoding="utf-8").read()
    marker = f"// --- b4-{area} ---"
    if marker in schema:  # replace the previous copy so edits to the fragment flow through
        head, _, rest = schema.partition(marker)
        nxt = re.search(r"^// --- b[0-9]-[\w-]+ ---$", rest, re.M)
        tail = rest[nxt.start():] if nxt else ""
        schema = head.rstrip("\n") + "\n" + (tail if tail else "")
    schema = schema.rstrip("\n") + f"\n\n{marker}\n{frag.strip()}\n"
    out = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "b2-prisma-to-sql.py"), f], capture_output=True, text=True, check=True).stdout
    open(f[:-8] + ".sql", "w", encoding="utf-8").write(out)
    sqls.append(f"-- ===== b4-{area} =====\n{out.strip()}\n")
alter = os.path.join(PR, "fragments", "b4-alter.sql")
if os.path.exists(alter): sqls.append("-- ===== b4-alter =====\n" + open(alter, encoding="utf-8").read().strip() + "\n")
mig = os.path.join(PR, "migrations", "20270801090000_b4_portal_extension")
os.makedirs(mig, exist_ok=True)
open(os.path.join(mig, "migration.sql"), "w", encoding="utf-8").write("-- Batch B4 portal extension (additive only).\n\n" + "\n".join(sqls))
open(schema_p, "w", encoding="utf-8").write(schema)
print(f"assembled {len(sqls)} sql parts")
