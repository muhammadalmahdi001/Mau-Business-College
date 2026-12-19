#!/usr/bin/env python3
"""Builds frontend/src/pages/admin/AdminA43Console.tsx from the three A43 routers so every endpoint has a form. Run after changing a router."""
import re, json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
CODES = {
 "cnt": ("Content", "registry-cnt43", dict(archive="CNT008", rich="CNT009", tables="CNT011", docEmbed="CNT015", presEmbed="CNT016", interEmbed="CNT018", math="CNT019", prereq="CNT023", minutes="CNT025", notes="CNT030", compare="CNT032", collab="CNT034", release="CNT037", visibility="CNT038", expiry="CNT039", reuse="CNT040", owner="CNT042", licence="CNT043", attribution="CNT044", cite="CNT045", a11y="CNT046", qa="CNT048", exporter="CNT050", print="CNT051", translate="CNT052", localise="CNT053", activities="CNT054", checks="CNT055", glossary="CNT056", summary="CNT057", reading="CNT058", objectives="CNT059", changes="CNT060")),
 "live": ("Live classes", "registry-live43", dict(video="LIVE007", audio="LIVE008", screen="LIVE009", chat="LIVE010", breakout="LIVE013", polls="LIVE014", board="LIVE015", files="LIVE016", expiry="LIVE020", part="LIVE022", late="LIVE023", cancel="LIVE024", series="LIVE028", cal="LIVE029", access="LIVE030", captions="LIVE031", transcript="LIVE032", lowbw="LIVE033", feedback="LIVE034", incidents="LIVE035", security="LIVE037", dl="LIVE038")),
 "mob": ("Mobile", "registry-mob43", dict(dash="MOB002", nav="MOB003", resources="MOB005", assign="MOB006", quiz="MOB007", notif="MOB008", agenda="MOB009", progress="MOB010", upload="MOB011", evidence="MOB012", pack="MOB014", offProg="MOB015", sync="MOB016", conflicts="MOB017", recoverUp="MOB018", recoverQuiz="MOB019", images="MOB021", media="MOB022", pwa="MOB023", updates="MOB024")),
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
ops += [dict(group="Mobile", code="MOB023", label="Web app manifest", method="GET", path="/registry-mob43/pwa/manifest.webmanifest", fields=[]), dict(group="Mobile", code="MOB023", label="Install checklist", method="GET", path="/registry-mob43/pwa/checklist", fields=[dict(name="sw", label="Service worker registered (1/0)", kind="text", at="query"), dict(name="manifest", label="Manifest linked (1/0)", kind="text", at="query")]), dict(group="Mobile", code="MOB024", label="Check for an app update", method="GET", path="/registry-mob43/app/version", fields=[dict(name="installed", label="Installed version", kind="text", at="query")])]
body = (root / "frontend/src/pages/admin/AdminA42Console.tsx").read_text()
tail = body[body.index("export default function AdminA42Console"):].replace("AdminA42Console", "AdminA43Console").replace("/admin/a42-console", "/admin/a43-console").replace("Paths, Practice & Analytics Console", "Content, Live & Mobile Console").replace("Paths, practice, accessibility and analytics: staff console", "Content, live classes and mobile: staff console")
tail = tail.replace("if (format) { const b = await apiFetchBlob(url);", "if (format || op.bin) { const b = await apiFetchBlob(url);")
head = body[: body.index("const OPS: Op[] = [")].replace("A42 — one staff console that gives every A42 staff-side action a form: media alternatives, document checks, exam arrangements, remediation tasks, assistive-technology tests, path unlock rules, remedial/enrichment paths, assignments, diagnostics, referrals", "A43 — one console that gives every A43 content, live-class and mobile action a form. Generated by scripts/gen-a43-console.py from the three A43 routers.").replace("dl?: boolean;", "dl?: boolean; bin?: boolean;")
head = "\n".join(["// A43 — one console that gives every A43 content, live-class and mobile action a form. Generated by scripts/gen-a43-console.py from the three A43 routers."] + head.split("\n")[1:])
head = "\n".join(l for l in head.split("\n") if not l.startswith("const id = (name"))
out = head + "const OPS: Op[] = " + json.dumps(ops, indent=0) + ";\n\n" + tail
(root / "frontend/src/pages/admin/AdminA43Console.tsx").write_text(out)
print(len(ops), "operations;", len({o["code"] for o in ops}), "feature codes")
