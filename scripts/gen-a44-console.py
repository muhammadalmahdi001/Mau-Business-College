#!/usr/bin/env python3
"""Builds frontend/src/pages/admin/AdminA44Console.tsx from the three A43 routers so every endpoint has a form. Run after changing a router."""
import re, json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
CODES = {
 "col": ("Collaboration", "registry-col44", dict(topics="COL002", prompts="COL003", attach="COL006", notices="COL008", search="COL009", moderation="COL010", reports="COL011", edits="COL012", access="COL013", anon="COL014", graded="COL015", rubrics="COL016", interactions="COL017", groupSpaces="COL018", study="COL019", members="COL020", groupWork="COL021", sharedDocs="COL022", workspaces="COL023", peer="COL025", contrib="COL026", exporter="COL027", conduct="COL028", escalation="COL029", harassment="COL030", acks="COL031", retention="COL032", tbl="COL033", ideas="COL034", archive="COL035")),
 "dev": ("Developer and operations", "registry-dev44", dict(authTests="DEV003", authzTests="DEV004", contract="DEV005", sandbox="DEV010", testData="DEV011", configDocs="DEV013", errors="DEV016", deps="DEV017", sbom="DEV018", licences="DEV019", build="DEV020", quality="DEV022", staticSec="DEV023", rollback="DEV024", notes="DEV025", secrets="DEV027", migrations="DEV028", usage="DEV029", runbooks="DEV030")),
 "extn": ("Extensions and configuration", "registry-extn44", dict(plugins="EXTN001", perms="EXTN002", config="EXTN003", versions="EXTN004", review="EXTN005", install="EXTN006", removal="EXTN007", integrations="EXTN008", activityTypes="EXTN009", reportDefs="EXTN010", courseTpl="EXTN011", assessTpl="EXTN012", scales="EXTN013", policies="EXTN014", meta="EXTN015", notifTpl="EXTN017", locales="EXTN019", trail="EXTN020")),
 "mob": ("Mobile safeguards", "registry-mob44", dict(security="MOB025", local="MOB026", expiry="MOB027", offlineAssess="MOB028", compat="MOB029", analytics="MOB030")),
}
BIN = re.compile(r"/(export|print|ics|captions\.:ext|agenda\.ics)$|/ics$")
def human(s): return re.sub(r"[-_]", " ", re.sub(r"([a-z])([A-Z])", r"\1 \2", s)).strip().lower()
def split_top(s, ch=","):
    out, depth, cur, q = [], 0, "", None
    for c in s:
        if q:
            cur += c
            if c == q: q = None
            continue
        if c in "\"'`": q = c; cur += c; continue
        if c in "([{": depth += 1
        if c in ")]}": depth -= 1
        if c == ch and depth == 0: out.append(cur); cur = ""
        else: cur += c
    if cur.strip(): out.append(cur)
    return out
def kind_of(t):
    t = t.strip()
    if t.startswith("date") or "z.string().datetime" in t: return "datetime"
    if "z.boolean" in t: return "bool"
    if re.search(r"z\.number|\.int\(\)", t) and "z.array" not in t: return "number"
    if re.search(r"z\.(array|record|unknown|object|union)", t): return "json"
    m = re.search(r"\.max\((\d+)\)", t)
    if m and int(m.group(1)) >= 600: return "area"
    return "text"
ops = []
for key, (group, mount, amap) in CODES.items():
    src = (root / f"backend/src/routes/{mount}.ts").read_text()
    aliases = dict(re.findall(r'import \* as (\w+) from "\.\./lib/([\w-]+?)(?:-service)?\.js"', src))
    for line in src.splitlines():
        m = re.match(r'\s*ep\(R, "(get|post|put|delete)", (`[^`]+`|"[^"]+"), (.*)$', line)
        if not m: continue
        method, path, rest = m.group(1).upper(), m.group(2)[1:-1], m.group(3)
        am = re.search(r"\b(\w+)\.(\w+)\(", rest.split("=>", 1)[1] if "=>" in rest else rest)
        parts = split_top(rest)
        schema = parts[1].strip() if len(parts) > 1 else "null"
        alias, fn = (am.group(1), am.group(2)) if am else ("", "")
        segs = ["documents", "presentations", "interactives"] if "${seg}" in path else [None]
        for seg in segs:
            p = path.replace("${seg}", seg or "")
            a = {"documents": "docEmbed", "presentations": "presEmbed", "interactives": "interEmbed"}[seg] if seg else alias
            code = amap.get(a, "")
            if not code: continue
            fields = []
            for pm in re.findall(r":(\w+)", p.replace(".:ext", "")): fields.append(dict(name=pm, label=human(pm) + " id" if pm in ("id",) else human(pm), at="path"))
            if schema.startswith("z.object({") or schema.startswith("z.object({"):
                inner = schema[len("z.object({"):]
                inner = inner[: inner.rfind("})")]
                for kv in split_top(inner):
                    if ":" not in kv: continue
                    k, t = kv.split(":", 1); fields.append(dict(name=k.strip(), label=human(k.strip()), kind=kind_of(t), at="body"))
            elif schema.startswith("url"):
                fields += [dict(name="url", label="Link", kind="text", at="body"), dict(name="title", label="Title", kind="text", at="body")]
            elif schema.startswith("spec"): pass
            for qm in re.findall(r'q\("(\w+)"\)', rest):
                if not any(f["name"] == qm for f in fields): fields.append(dict(name=qm, label=human(qm), kind="number" if re.search(r'Number\(q\("%s"' % qm, rest) else "text", at="query"))
            fields = [dict(f, label="Lesson id" if f["name"] == "id" and "lessons" in p else "Session id" if f["name"] == "id" and "sessions" in p else "Course id" if f["name"] == "id" and "courses" in p else f["label"].capitalize()) if f["at"] == "path" else dict(f, label=f["label"].capitalize()) for f in fields]
            label = (human(a) if not seg else seg) + ": " + human(fn or p.strip("/").split("/")[-1])
            op = dict(group=group, code=code, label=label.capitalize(), method=method, path=f"/{mount}{p}", fields=fields)
            if BIN.search(p): op["bin"] = True
            ops.append(op)
body = (root / "frontend/src/pages/admin/AdminA42Console.tsx").read_text()
tail = body[body.index("export default function AdminA42Console"):].replace("AdminA42Console", "AdminA44Console").replace("/admin/a42-console", "/admin/a44-console").replace("Paths, Practice & Analytics Console", "Collaboration, Developer, Extension & Mobile Console").replace("Paths, practice, accessibility and analytics: staff console", "Collaboration, developer tools, extensions and mobile safeguards: staff console")
tail = tail.replace("if (format) { const b = await apiFetchBlob(url);", "if (format || op.bin) { const b = await apiFetchBlob(url);")
head = body[: body.index("const OPS: Op[] = [")].replace("A42 — one staff console that gives every A42 staff-side action a form: media alternatives, document checks, exam arrangements, remediation tasks, assistive-technology tests, path unlock rules, remedial/enrichment paths, assignments, diagnostics, referrals", "A44 — one console that gives every A44 collaboration, developer, extension and mobile action a form. Generated by scripts/gen-a44-console.py from the four A44 routers.").replace("dl?: boolean;", "dl?: boolean; bin?: boolean;")
head = "\n".join(["// A44 — one console that gives every A44 collaboration, developer, extension and mobile action a form. Generated by scripts/gen-a44-console.py from the four A44 routers."] + head.split("\n")[1:])
head = "\n".join(l for l in head.split("\n") if not l.startswith("const id = (name"))
out = head + "const OPS: Op[] = " + json.dumps(ops, indent=0) + ";\n\n" + tail
(root / "frontend/src/pages/admin/AdminA44Console.tsx").write_text(out)
print(len(ops), "operations;", len({o["code"] for o in ops}), "feature codes")
