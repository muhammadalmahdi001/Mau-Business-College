#!/usr/bin/env python3
"""Emit Prisma models + matching SQL migration from a compact spec.
Usage: python3 scripts/gen-models.py SPEC.txt [MIGRATION_FOLDER_NAME]
MIGRATION_FOLDER_NAME defaults to the A33 folder 20261030090000_a33_registry_ops (created if missing; appended to if present).
Spec lines:  model Name  # comment
             field name Type[?] [default]   (Type: S I B D J F ; '?' optional ; default: now | literal)
             unique a,b  /  index a,b
"""
import sys,re
T={"S":("String","TEXT"),"I":("Int","INTEGER"),"B":("Boolean","BOOLEAN"),"D":("DateTime","TIMESTAMP(3)"),"J":("Json","JSONB"),"F":("Float","DOUBLE PRECISION")}
import os
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","backend","prisma")+"/"
MIG=ROOT+"migrations/"+(sys.argv[2] if len(sys.argv)>2 else "20261030090000_a33_registry_ops")+"/migration.sql"
models=[];cur=None
for raw in open(sys.argv[1]):
    line=raw.rstrip("\n")
    if not line.strip(): continue
    p=line.split()
    if p[0]=="model": cur={"name":p[1],"note":" ".join(p[2:]).lstrip("# "),"f":[],"u":[],"i":[]};models.append(cur)
    elif p[0]=="field":
        t=p[2];opt=t.endswith("?");t=t.rstrip("?");d=p[3] if len(p)>3 else None
        cur["f"].append((p[1],t,opt,d))
    elif p[0]=="unique":cur["u"].append(" ".join(p[1:]))
    elif p[0]=="index":cur["i"].append(" ".join(p[1:]))
schema="";sql=""
for m in models:
    schema+=f"\n// {m['note']}\nmodel {m['name']} {{\n  id String @id @default(cuid())\n"
    cols=['  "id" TEXT NOT NULL']
    for n,t,opt,d in m["f"]:
        pt,st=T[t];dflt="";sdef=""
        if d=="now": dflt=" @default(now())";sdef=" DEFAULT CURRENT_TIMESTAMP"
        elif d is not None:
            if t=="S": dflt=f' @default("{d}")';sdef=f" DEFAULT '{d}'"
            elif t=="B": dflt=f" @default({d})";sdef=f" DEFAULT {d}"
            else: dflt=f" @default({d})";sdef=f" DEFAULT {d}"
        schema+=f"  {n} {pt}{'?' if opt else ''}{dflt}\n"
        cols.append(f'  "{n}" {st}{"" if opt else " NOT NULL"}{sdef}')
    for u in m["u"]: schema+=f"  @@unique([{u}])\n"
    for i in m["i"]: schema+=f"  @@index([{i}])\n"
    schema+="}\n"
    cols.append(f'  CONSTRAINT "{m["name"]}_pkey" PRIMARY KEY ("id")')
    sql+=f'CREATE TABLE "{m["name"]}" (\n'+",\n".join(cols)+"\n);\n"
    for u in m["u"]:
        c=[x.strip() for x in u.split(",")];sql+=f'CREATE UNIQUE INDEX "{m["name"]}_{"_".join(c)}_key" ON "{m["name"]}"('+", ".join(f'"{x}"' for x in c)+");\n"
    for i in m["i"]:
        c=[x.strip() for x in i.split(",")];sql+=f'CREATE INDEX "{m["name"]}_{"_".join(c)}_idx" ON "{m["name"]}"('+", ".join(f'"{x}"' for x in c)+");\n"
    sql+="\n"
open(ROOT+"schema.prisma","a").write(schema)
import os
os.makedirs(os.path.dirname(MIG),exist_ok=True)
open(MIG,"a").write(sql)
print("added",[m["name"] for m in models])
