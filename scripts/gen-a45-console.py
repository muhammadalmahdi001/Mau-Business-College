#!/usr/bin/env python3
"""Builds frontend/src/pages/admin/AdminA44Console.tsx from the three A43 routers so every endpoint has a form. Run after changing a router."""
import re, json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
import glob
def codes_by_slug():
    out = {}
    for f in glob.glob(str(root / "backend/src/lib/*-service.ts")):
        m = re.match(r"// A45 ((?:AI|INT|INTG|TST)\d{3}) ", open(f).readline())
        if m: out[pathlib.Path(f).name[:-len("-service.ts")]] = m.group(1)
    return out
SLUG = codes_by_slug()
CODES = {
 "ai": ("AI gateway and policy", "registry-ai45"), "aitrust": ("AI trust and privacy", "registry-aitrust45"),
 "int": ("Academic integrity", "registry-int45"), "intg": ("Integrations", "registry-intg45"), "tst": ("Test packs", "registry-tst45"),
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
for key, (group, mount) in CODES.items():
    src = (root / f"backend/src/routes/{mount}.ts").read_text()
    aliases = dict(re.findall(r'import \* as (\w+) from "\.\./lib/([\w-]+?)(?:-service)?\.js"', src))
    amap = {al: SLUG.get(sl, "") for al, sl in aliases.items()}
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
body = (root / "frontend/src/pages/admin/AdminA44Console.tsx").read_text()
tail = body[body.index("export default function AdminA44Console"):].replace("AdminA44Console", "AdminA45Console").replace("/admin/a44-console", "/admin/a45-console")
tail = re.sub(r"Collaboration, Developer, Extension & Mobile Console", "AI, Integrity, Integration & Test Console", tail)
head = body[: body.index("const OPS: Op[] = [")]
head = "\n".join(["// A45 — one console that gives every A45 AI, integrity, integration and test-pack action a form. Generated by scripts/gen-a45-console.py from the five A45 routers."] + head.split("\n")[1:])
out = head + "const OPS: Op[] = " + json.dumps(ops, indent=0) + ";\n\n" + tail
(root / "frontend/src/pages/admin/AdminA45Console.tsx").write_text(out)
print(len(ops), "operations;", len({o["code"] for o in ops}), "feature codes")
