#!/usr/bin/env python3
"""A47: builds frontend/src/lib/workspace-catalogue.ts from the routers: every endpoint that no hand-built page calls, grouped by register row.
Run `python3 scripts/lms-ui-gap.py` first (writes docs/ui-gap.json), then this. The catalogue only carries data (path, method, fields, enums, portals);
the screens are hand-written in frontend/src/components/workspace and frontend/src/pages/workspace."""
import re, json, glob, pathlib, collections
root = pathlib.Path(__file__).resolve().parent.parent
gap = json.load(open(root / "docs/ui-gap.json"))
rows = gap["rows"]
def human(s): return re.sub(r"\s+", " ", re.sub(r"[-_:]", " ", re.sub(r"([a-z])([A-Z])", r"\1 \2", s))).strip()
def split_top(s, ch=","):
    out, depth, cur, q = [], 0, "", None
    i = 0
    while i < len(s):
        c = s[i]
        if q:
            cur += c
            if c == "\\" and i + 1 < len(s): cur += s[i + 1]; i += 1
            elif c == q: q = None
        elif c in "\"'`": q = c; cur += c
        elif c in "([{": depth += 1; cur += c
        elif c in ")]}": depth -= 1; cur += c
        elif c == ch and depth == 0: out.append(cur); cur = ""
        else: cur += c
        i += 1
    if cur.strip(): out.append(cur)
    return out
def kind_of(t):
    t = t.strip()
    if re.search(r"z\.enum\(", t): return "enum"
    if "datetime" in t or t.startswith("date"): return "datetime"
    if "z.boolean" in t or "bool" == t[:4]: return "bool"
    if re.match(r"z\.(coerce\.)?number|z\.number", t) or re.match(r"z\.string\(\)\.regex", t) is None and re.search(r"\.int\(\)", t) and "array" not in t: return "number"
    if re.search(r"z\.(array|record|unknown|object|union|any)", t): return "json"
    m = re.search(r"\.max\((\d+)\)", t)
    if m and int(m.group(1)) >= 500: return "area"
    return "text"
def parse_object(s, consts):
    s = s.strip()
    if re.fullmatch(r"\w+", s) and s in consts: return parse_object(consts[s], consts)
    m = re.match(r"(?:z\.object\(|\w+\.extend\()\s*\{", s)
    if not m: return []
    start = s.index("{", m.start()); d = 0; end = start
    for i in range(start, len(s)):
        if s[i] == "{": d += 1
        elif s[i] == "}":
            d -= 1
            if d == 0: end = i; break
    out = []
    for kv in split_top(s[start + 1:end]):
        if ":" not in kv: continue
        k, t = kv.split(":", 1); k = k.strip().strip("\"'")
        if not re.fullmatch(r"\w+", k): continue
        kd = kind_of(t); f = {"name": k, "label": human(k).capitalize(), "kind": kd, "at": "body", "req": not re.search(r"\.(optional|default|nullable|nullish)\(", t)}
        if kd == "enum":
            em = re.search(r"z\.enum\(\s*\[([^\]]*)\]", t)
            f["options"] = re.findall(r"[\"']([^\"']+)[\"']", em.group(1)) if em else []
            if not f["options"]: f["kind"] = "text"
        out.append(f)
    return out
FILE_CONSTS = {}
def consts_of(path):
    if path in FILE_CONSTS: return FILE_CONSTS[path]
    t = open(path, errors="replace").read(); out = {}
    for m in re.finditer(r"\n(?:export )?const (\w+)\s*=\s*", t):
        i = m.end(); d = 0; j = i
        while j < len(t):
            c = t[j]
            if c in "([{": d += 1
            elif c in ")]}": d -= 1
            if d == 0 and c in ";\n" and j > i: break
            j += 1
        if t[i:i + 2] == "z." or t[i:i + 6] in ("z.obje",): out[m.group(1)] = t[i:j]
    FILE_CONSTS[path] = out; return out
# re-read the statement for each endpoint to get schema + query params (the gap file stores only summaries)
imp = {}
idx = (root / "backend/src/index.ts").read_text()
for m in re.finditer(r'import \{ (\w+) \} from "\./routes/([\w-]+)\.js"', idx): imp[m.group(2)] = m.group(1)
def stmts(text):
    for m in re.finditer(r"(?<![\w.])(?:ep|\w+\.(?:get|post|put|delete|patch))\(", text):
        i = m.end(); d = 1; q = None
        while i < len(text) and d:
            c = text[i]
            if q:
                if c == "\\": i += 1
                elif c == q: q = None
            elif c in "\"'`": q = c
            elif c == "(": d += 1
            elif c == ")": d -= 1
            i += 1
        yield text[m.start():i]
detail = {}
for f in glob.glob(str(root / "backend/src/routes/*.ts")):
    name = pathlib.Path(f).stem; text = open(f, errors="replace").read(); cs = consts_of(f)
    for st in stmts(text):
        h = re.match(r"(?:ep\(\s*\w+\s*,\s*\"(\w+)\"\s*,|\w+\.(\w+)\()\s*(`/[^`]*`|\"/[^\"]*\"|'/[^']*')", st)
        if not h: continue
        method = (h.group(1) or h.group(2)).upper(); path = h.group(3)[1:-1]
        parts = split_top(st[st.index("(") + 1:-1])
        schema = ""
        if st.startswith("ep(") and len(parts) > 4: schema = parts[4].strip()
        fields = [dict(name=p, label=("Record id" if p == "id" else human(p).capitalize()), kind="text", at="path", req=True) for p in re.findall(r":(\w+)", path)]
        if method in ("POST", "PUT", "PATCH", "DELETE") and schema and schema != "null": fields += parse_object(schema, cs)
        for qm in re.findall(r'\bq\("(\w+)"\)', st) + re.findall(r'req\.query\.(\w+)', st):
            if not any(x["name"] == qm for x in fields): fields.append(dict(name=qm, label=human(qm).capitalize(), kind="number" if re.search(r'Number\(\s*q\("%s"\)' % qm, st) else "text", at="query", req=False))
        detail[(name, method, path)] = fields
BIN = re.compile(r"(export|print|ics|csv|pdf|download|slip|zip|xlsx|certificate/file)(\.\w+)?$|\.(csv|ics|pdf)$")
WEBHOOK = re.compile(r"webhook|callback|jwks|/public/|/sweep|/cron|/hook|oidc|signed|/internal/|/sync/inbound|/launch/")
def portals(roles):
    r = roles or ""
    if r in ("[]", ""): return ["student", "trainer", "admin"]
    out = []
    if re.search(r"STUDENT|LEARNER", r): out.append("student")
    if re.search(r"TRAINER|TEACH|ANY|ALL|STAFF_ALL|INSTRUCT", r): out.append("trainer")
    if not out or re.search(r"ADMIN|OFFICE|STAFF|OVERSIGHT|SUPER|REGISTRAR|PRINCIPAL|QA|AUDIT|REVIEW|DEV|SEE|VIEW|READ|REC|EXAM|ADM|MANAGE|FINANCE|LIB|ICT|HR", r) or "student" not in out and "trainer" not in out: out.append("admin")
    if re.search(r"\bANY\b|STUDENT.*TRAINER", r): out = sorted(set(out + ["student", "trainer", "admin"]))
    return sorted(set(out), key=["student", "trainer", "admin"].index)
def refine(pt, path, title):
    if len(pt) < 3: return pt
    t = (path + " " + title).lower()
    if re.search(r"trainer|instructor|tutor|marking|grader|lecturer", t): return ["trainer", "admin"]
    if re.search(r"student|learner|my-|/me/|self-service|\bmy\b", t): return ["student", "admin"] if not re.search(r"admin|register|policy|retention|sweep|audit|template|governance", t) else ["admin"]
    if re.search(r"admin|registrar|governance|retention|audit|backup|restore|policy|sweep|compliance|integration|provider|quota|tenant|security|incident|release|monitor", t): return ["admin"]
    return pt
sections = collections.OrderedDict()
backend_only = []
for e in gap["endpoints"]:
    if e["ui"]: continue
    fields = detail.get((e["file"], e["method"], re.sub(r"^/api/[^/]+", "", e["path"]) if False else None), None)
    # find detail by file+method+path tail (mount prefix removed)
    tail = None
    for (fn, me, pa), fl in detail.items():
        if fn == e["file"] and me == e["method"] and e["path"].endswith(re.sub(r"\$\{[^}]+\}", ":x", pa)) and (tail is None or len(pa) > len(tail[0])): tail = (pa, fl)
    fields = tail[1] if tail else []
    # the generator wrote ':x' for ${...} segments; normalise names for path fields
    path = e["path"]
    if WEBHOOK.search(path) and e["method"] == "POST" and not any(f["at"] == "body" for f in fields) or re.search(r"webhook|jwks|callback", path):
        backend_only.append({"path": path, "method": e["method"], "codes": e["codes"], "why": "signed callback, webhook or key endpoint: called by another system, not a person"}); continue
    codes = e["codes"][:1] or ["MISC-" + e["file"]]
    code = codes[0]
    tailseg = [s for s in path.split("/") if s and not s.startswith(":")]
    label = human(" ".join(tailseg[-2:] if len(tailseg) > 2 and tailseg[1] not in ("registry",) else tailseg[-1:])) or "Overview"
    # label: last two meaningful segments beyond the mount
    mount_len = 2
    seg = [s for s in path.split("/")[3:] if s and not s.startswith(":")]
    label = human(" ".join(seg[-2:])) if seg else "Overview"
    if e["method"] != "GET": label = {"POST": "", "PUT": "Update ", "PATCH": "Update ", "DELETE": "Remove "}[e["method"]] + label
    bin_ = bool(BIN.search(path))
    s = sections.setdefault(code, {"code": code, "title": rows.get(code, {}).get("feature") or human(e["file"]).capitalize(), "module": (rows.get(code, {}).get("module") or "Other: " + human(e["file"])), "ops": []})
    s["ops"].append({"m": e["method"], "p": path, "l": label[:1].upper() + label[1:], "f": fields, "r": e["roles"], "pt": refine(portals(e["roles"]), path, rows.get(code, {}).get("feature", "")), **({"bin": 1} if bin_ else {})})
mods = collections.OrderedDict()
for c, s in sections.items():
    raw = s["module"]
    if raw.startswith("Other: "): key = ("misc", "Other tools (routes without a register row)")
    else:
        parts = [x.strip() for x in raw.split(":")]
        key = (parts[1 if parts[0] == "LMS" and len(parts) > 2 and parts[1] and len(parts[1]) <= 3 and False else 0].lower(), parts[-1])
    mods.setdefault(key, []).append(s)
out_dir = root / "frontend/src/lib/workspace"; out_dir.mkdir(exist_ok=True)
for f in out_dir.glob("*.ts"): f.unlink()
HEAD = "// A47 — generated by scripts/gen-a47-workspace.py from the routers (every endpoint no hand-built page called, grouped by register row). Do not edit by hand.\nimport type { WSection } from \"../workspace-types\";\n"
meta = []
for (slug, name), secs in sorted(mods.items()):
    secs.sort(key=lambda x: x["code"])
    (out_dir / f"{slug}.ts").write_text(HEAD + "const sections: WSection[] = " + json.dumps(secs, separators=(",", ":")) + ";\nexport default sections;\n")
    meta.append({"slug": slug, "name": name, "sections": len(secs), "ops": sum(len(x["ops"]) for x in secs), "portals": sorted({p for x in secs for o in x["ops"] for p in o["pt"]}, key=["student", "trainer", "admin"].index)})
idx_ts = "// A47 — generated by scripts/gen-a47-workspace.py. Module list for the workspace hub; each module loads its own chunk on demand.\nimport type { WSection } from \"./workspace-types\";\nexport type WModuleMeta = { slug: string; name: string; sections: number; ops: number; portals: (\"student\" | \"trainer\" | \"admin\")[] };\nexport const WORKSPACE_MODULES: WModuleMeta[] = " + json.dumps(meta, indent=0) + ";\nconst loaders: Record<string, () => Promise<{ default: WSection[] }>> = {\n" + "".join(f'  "{m["slug"]}": () => import("./workspace/{m["slug"]}"),\n' for m in meta) + "};\nexport const loadWorkspaceModule = (slug: string) => (loaders[slug] ? loaders[slug]() : Promise.reject(new Error(\"Unknown area.\"))).then((m) => m.default);\n"
(root / "frontend/src/lib/workspace-index.ts").write_text(idx_ts)
(root / "docs/workspace-map.json").write_text(json.dumps({sec["code"]: {"area": slug, "portals": sorted({p for o in sec["ops"] for p in o["pt"]}, key=["student", "trainer", "admin"].index), "ops": len(sec["ops"])} for (slug, name), secs in mods.items() for sec in secs}))
(root / "docs/backend-only-endpoints.json").write_text(json.dumps(backend_only, indent=0))
n_ops = sum(len(s["ops"]) for s in sections.values())
print(f"{len(meta)} modules, {len(sections)} sections, {n_ops} operations; backend-only {len(backend_only)}")
