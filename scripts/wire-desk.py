#!/usr/bin/env python3
"""Wires hand-built desks into the app: page wrapper, lazy route in App.tsx, sidebar link, admin role entry.
Usage: wire-desk.py <batch> '<json list of {portal,file,path,label,import,comp,roles?}>'   (run from repo root)"""
import json, re, sys
batch, spec = sys.argv[1], json.loads(sys.argv[2])
SRC = "frontend/src/"
shell = {"admin": ("Administration", "adminLinks"), "trainer": ("Trainer", "trainerLinks"), "student": ("Student portal", "studentLinks")}
def rd(p): return open(SRC + p).read()
def wr(p, s): open(SRC + p, "w").write(s)
app = rd("App.tsx"); lines = app.split("\n")
for p in spec:
    role, links = shell[p["portal"]]
    name = p["file"]
    page = f'''// {batch} — {p["label"]} ({p["portal"]}).
import PortalShell from "../../components/portal/PortalShell";
import {{ {p["comp"]} }} from "{p["import"]}";
import {{ useCurrentUserName }} from "../../lib/api";
import {{ {links} as links }} from "./{links}";

export default function {name}() {{
  const userName = useCurrentUserName();
  return (
    <PortalShell role="{role}" links={{links}} userName={{userName}}>
      <{p["comp"]} />
    </PortalShell>
  );
}}
'''
    import os
    target = SRC + f'pages/{p["portal"]}/{name}.tsx'
    if os.path.exists(target) and f"// {batch} " not in open(target).read(200):
        sys.exit(f"REFUSING: {target} already exists and was not written by {batch}. Pick another page name.")
    wr(f'pages/{p["portal"]}/{name}.tsx', page)
    lazy = f'const {name} = lazy(() => import("./pages/{p["portal"]}/{name}")); // {batch}'
    if lazy not in lines:
        i = next(i for i, l in enumerate(lines) if l.startswith("function PublicLayout"))
        while lines[i - 1].strip() == "": i -= 1
        lines.insert(i, lazy)
    route = f'        <Route path="{p["path"]}" element={{<{name} />}} />'
    if route not in lines:
        idx = [i for i, l in enumerate(lines) if f'<Route path="/{p["portal"]}/' in l]
        lines.insert(idx[-1] + 1, route)
    lp = f'pages/{p["portal"]}/{links}.ts'; ls = rd(lp)
    if f'"{p["path"]}"' not in ls:
        k = ls.rindex("\n];")
        wr(lp, ls[:k] + f'\n  {{ to: "{p["path"]}", label: "{p["label"]}" }},' + ls[k:])
    if p["portal"] == "admin" and p.get("roles"):
        ra = rd("lib/role-access.ts")
        if f'"{p["path"]}"' not in ra:
            rl = ra.split("\n")
            idx = [i for i, l in enumerate(rl) if l.startswith('  "/admin/')]
            roles = ", ".join(f'"{r}"' for r in p["roles"])
            rl.insert(idx[-1] + 1, f'  "{p["path"]}": [{roles}], // {batch}')
            wr("lib/role-access.ts", "\n".join(rl))
wr("App.tsx", "\n".join(lines))
print("wired", len(spec), "pages")
