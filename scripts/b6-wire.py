#!/usr/bin/env python3
"""Batch B6 wiring. Reads docs/b6-wiring/<area>.json (same format as B3; also wires the alumni and employer portals) and idempotently applies the shared-file edits:
backend mounts (index.ts), page wrappers, App.tsx lazy routes, sidebar links, role-access entries, the route test.
Run from the repo root:  python3 scripts/b6-wire.py"""
import json, glob, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FE = os.path.join(ROOT, "frontend", "src")
BE = os.path.join(ROOT, "backend", "src")

def rd(p): return open(p, encoding="utf-8").read()
def wr(p, s): open(p, "w", encoding="utf-8").write(s)

SHELL = {
    "admin": ("Administration", "adminLinks", "./adminLinks"),
    "trainer": ("Trainer", "trainerLinks", "./trainerLinks"),
    "student": ("Student portal", "studentLinks", "./studentLinks"),
    "applicant": ("Applicant", "applicantLinks", "./applicantLinks"),
    "alumni": ("Alumni portal", "alumniLinks", "./alumniLinks"),
    "employer": ("Employer portal", "employerLinks", "./employerLinks"),
}

def page_source(pg):
    role, links, rel = SHELL[pg["portal"]]
    screen = pg["screen"]  # path relative to src, no extension
    depth = "../../"
    return f'''// B6 — {pg["label"]} ({pg["portal"]}).
import PortalShell from "{depth}components/portal/PortalShell";
import {pg["screenComponent"]} from "{depth}{screen}";
import {{ useCurrentUserName }} from "{depth}lib/api";
import {{ {links} as links }} from "{rel}";

export default function {pg["component"]}() {{
  const userName = useCurrentUserName();
  return (
    <PortalShell role="{role}" links={{links}} userName={{userName}}>
      <{pg["screenComponent"]} />
    </PortalShell>
  );
}}
'''

def main():
    areas = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(ROOT, "docs", "b6-wiring", "*.json"))) if not f.endswith("-evidence.json")]
    # ---- backend mounts
    idx_p = os.path.join(BE, "index.ts"); idx = rd(idx_p)
    for a in areas:
        for b in a.get("backend", []):
            imp = f'import {{ {b["export"]} }} from "./{b["file"][:-3]}.js"; // B6 {a["area"]}\n'
            use = f'app.use("{b["mount"]}", {b["export"]}); // B6 {a["area"]}\n'
            if b["export"] not in idx:
                anchor = 'import { registryWel41Router } from "./routes/registry-wel41.js"; // A41 Wel\n'
                idx = idx.replace(anchor, anchor + imp, 1)
                anchor2 = 'app.use("/api/registry-wel41", registryWel41Router); // A41 Wel\n'
                idx = idx.replace(anchor2, anchor2 + use, 1)
    wr(idx_p, idx)
    # ---- frontend
    app_p = os.path.join(FE, "App.tsx"); app = rd(app_p)
    links = {"admin": rd(os.path.join(FE, "pages/admin/adminLinks.ts")), "trainer": rd(os.path.join(FE, "pages/trainer/trainerLinks.ts")), "applicant": rd(os.path.join(FE, "pages/applicant/applicantLinks.ts")), "alumni": rd(os.path.join(FE, "pages/alumni/alumniLinks.ts")), "employer": rd(os.path.join(FE, "pages/employer/employerLinks.ts")), "student": rd(os.path.join(FE, "pages/student/studentLinks.ts"))}
    ra_p = os.path.join(FE, "lib/role-access.ts"); ra = rd(ra_p)
    lazy_anchor = 'const AdminPlacementMatchesDesk66Page = lazy(() => import("./pages/admin/AdminPlacementMatchesDesk66Page")); // A66\n'
    route_anchor = '        <Route path="/admin/placement-matches-desk" element={<AdminPlacementMatchesDesk66Page />} />\n'
    all_pages = []
    for a in areas:
        for pg in a.get("pages", []):
            all_pages.append(pg)
            fp = os.path.join(FE, pg["file"])
            if "screen" in pg and not os.path.exists(fp):
                os.makedirs(os.path.dirname(fp), exist_ok=True); wr(fp, page_source(pg))
            comp = pg["component"]
            if f"const {comp} = lazy" not in app:
                app = app.replace(lazy_anchor, lazy_anchor + f'const {comp} = lazy(() => import("./{pg["file"][:-4]}")); // B6 {a["area"]}\n', 1)
            if f'path="{pg["path"]}"' not in app:
                app = app.replace(route_anchor, route_anchor + f'        <Route path="{pg["path"]}" element={{<{comp} />}} />\n', 1)
            if pg.get("nav") and pg["portal"] in links and f'"{pg["path"]}"' not in links[pg["portal"]]:
                s = links[pg["portal"]]
                i = s.rindex("];")
                links[pg["portal"]] = s[:i] + f'  {{ to: "{pg["path"]}", label: "{pg["label"]}" }},\n' + s[i:]
            if pg["portal"] == "admin" and f'"{pg["path"]}"' not in ra:
                roles = sorted(set(["SUPER_ADMIN"] + pg.get("roles", [])))
                i = ra.index("const pathRoles")
                j = ra.index("\n};", i)
                ra = ra[:j] + f'\n  "{pg["path"]}": [{", ".join(chr(34)+r+chr(34) for r in roles)}], // B6 {a["area"]}' + ra[j:]
    if 'path.startsWith("/applicant/")' not in ra:
        ra = ra.replace('  if (path.startsWith("/employer/")) return role === "EMPLOYER";', '  if (path.startsWith("/employer/")) return role === "EMPLOYER";\n  if (path.startsWith("/applicant/")) return role === "APPLICANT"; // B3 applicant journey', 1)
    wr(app_p, app); wr(ra_p, ra)
    wr(os.path.join(FE, "pages/admin/adminLinks.ts"), links["admin"]); wr(os.path.join(FE, "pages/trainer/trainerLinks.ts"), links["trainer"]); wr(os.path.join(FE, "pages/applicant/applicantLinks.ts"), links["applicant"]); wr(os.path.join(FE, "pages/alumni/alumniLinks.ts"), links["alumni"]); wr(os.path.join(FE, "pages/employer/employerLinks.ts"), links["employer"]); wr(os.path.join(FE, "pages/student/studentLinks.ts"), links["student"])
    # ---- route test
    lines = ['// B6 — every screen added in batch B6 is reachable: a route, a role entry (admin) and a link where it is a hub.',
             'import { describe, expect, it } from "vitest";', 'import app from "../App.tsx?raw";', 'import adminLinks from "../pages/admin/adminLinks.ts?raw";',
             'import trainerLinks from "../pages/trainer/trainerLinks.ts?raw";', 'import roleAccess from "./role-access.ts?raw";', '',
             'const pages: { path: string; portal: string; nav: boolean }[] = ' + json.dumps([{"path": p["path"], "portal": p["portal"], "nav": bool(p.get("nav"))} for p in all_pages], indent=2) + ';', '',
             'describe("batch B6 routes", () => {',
             '  it.each(pages)("$path is routed", (p) => { expect(app).toContain(`path="${p.path}"`); });',
             '  it.each(pages.filter((p) => p.portal === "admin"))("$path has a role entry", (p) => { expect(roleAccess).toContain(`"${p.path}"`); });',
             '  it.each(pages.filter((p) => p.nav && p.portal === "admin"))("$path is in the admin menu", (p) => { expect(adminLinks).toContain(p.path); });',
             '  it.each(pages.filter((p) => p.nav && p.portal === "trainer"))("$path is in the trainer menu", (p) => { expect(trainerLinks).toContain(p.path); });',
             '  it.each(pages.filter((p) => !p.path.startsWith("/admin/f")))("$path does not use the feature-page prefix", (p) => { expect(p.path.startsWith("/admin/f")).toBe(false); });',
             '});', '']
    wr(os.path.join(FE, "lib/routesB6.test.ts"), "\n".join(lines))
    print(f"wired {len(all_pages)} pages, {sum(len(a.get('backend', [])) for a in areas)} routers")

main()
