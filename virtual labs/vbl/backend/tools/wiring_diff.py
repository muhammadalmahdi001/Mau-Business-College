"""Batch 54: frontend <-> backend wiring diff, three ways.

  static   every API path the web app's JavaScript can call (call sites + path literals, with the per-file `base`/`P` aliases resolved),
           matched against the route table (vbl.api.routes.ROUTES)
  dynamic  the JSONL written by tools/api_trace (every HTTP request the browser suites made, who made it, status, matched route)
  backend  the route table itself, with each route classified: reached by the browser / referenced by the frontend / not reachable from a screen

Run from backend/:   python3 tools/wiring_diff.py [--trace trace.jsonl] [--json out.json] [--md out.md]
Exit 1 when the frontend calls something the backend does not serve (a hard wiring break) or the browser suites hit a 404/405/5xx on a route-table path.
"""

import argparse, collections, glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
os.environ.setdefault("VBL_SECRET", "x")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
APP = os.path.join(HERE, "..", "vbl", "static", "app")
VERBS = {
    "get": "GET",
    "post": "POST",
    "put": "PUT",
    "patch": "PATCH",
    "del": "DELETE",
    "listAll": "GET",
    "blob": "GET",
    "text": "GET",
}


def load_routes():
    import vbl.api.wsgi  # noqa: F401  (imports every route module)
    from vbl.api.routes import ROUTES

    out = []
    for r in ROUTES:
        rx = re.compile(
            "^" + re.sub(r"\\\{[^}]+\\\}", "[^/]+", re.escape(r["path"])) + "$"
        )
        out.append(
            dict(
                method=r["method"],
                path=r["path"],
                auth=r["auth"],
                tag=r["tag"],
                summary=r["summary"],
                rx=rx,
                body=r["body"],
                query=r["query"],
                scope=r["scope"],
            )
        )
    return out


# ---- static scan ------------------------------------------------------------------------------------------------------------------------
def read_template(src, i):
    """src[i] is a backtick; return (text with ${..} turned into {x}, index after closing backtick)."""
    out, i = [], i + 1
    while i < len(src):
        c = src[i]
        if c == "\\":
            out.append(src[i : i + 2])
            i += 2
            continue
        if c == "`":
            return "".join(out), i + 1
        if c == "$" and src[i + 1 : i + 2] == "{":
            depth, j = 1, i + 2
            while j < len(src) and depth:
                if src[j] == "`":  # nested template: skip it whole
                    _, j = read_template(src, j)
                    continue
                if src[j] == "{":
                    depth += 1
                elif src[j] == "}":
                    depth -= 1
                j += 1
            out.append("${" + src[i + 2 : j - 1] + "}")
            i = j
            continue
        out.append(c)
        i += 1
    return "".join(out), i


def read_string(src, i):
    q, i, out = src[i], i + 1, []
    while i < len(src) and src[i] != q:
        if src[i] == "\\":
            out.append(src[i + 1 : i + 2])
            i += 2
            continue
        out.append(src[i])
        i += 1
    return "".join(out), i + 1


def first_arg(src, i):
    """src[i] is just after '('. Return (kind, text, end) with kind lit|concat|expr."""
    while src[i] in " \n\t":
        i += 1
    if src[i] == "`":
        t, e = read_template(src, i)
    elif src[i] in "\"'":
        t, e = read_string(src, i)
    else:
        m = re.match(r"[^,)]*", src[i:])
        return "expr", m.group(0).strip(), i
    k = e
    while src[k] in " \n\t":
        k += 1
    return ("concat" if src[k] == "+" else "lit"), t, e


def normalise(t, aliases):
    """Turn a template into a route-like path: ${enc(x)} / ${x} -> {p}; known aliases and helper calls (base(c), tpath(c), P) are expanded first."""

    def expand(s, depth=0):
        def rep(m):
            expr = m.group(1).strip()
            mb = re.fullmatch(r"([A-Za-z_]\w*)\((.*)\)", expr)
            if mb and mb.group(1) == "base" and "base" not in aliases:
                return "/companies/{p}"
            if re.fullmatch(r"[A-Za-z_]\w*", expr) and expr in aliases and depth < 5:
                return expand(aliases[expr], depth + 1)
            if mb and mb.group(1) in aliases and depth < 5:
                return expand(aliases[mb.group(1)], depth + 1)
            return "{p}"

        return re.sub(r"\$\{((?:[^{}]|\{[^{}]*\})*)\}", rep, s)

    return expand(t)


def find_aliases(src):
    """Per file: [(position, NAME, template)] for NAME = `template` / "string" definitions that look like paths, and for NAME = base(c) / PC(c)
    style helper results. A call resolves a name to the nearest definition before it (the same short name, P or E, is reused for different paths)."""
    defs = []
    for m in re.finditer(
        r"(?:(?:const|let|var)\s+|,\s*)([A-Za-z_]\w*)\s*=\s*(`|\"|')", src
    ):
        i = m.end() - 1
        t, _ = read_template(src, i) if src[i] == "`" else read_string(src, i)
        if t.startswith("/") or t.startswith("${"):
            defs.append((m.start(), m.group(1), t))
    for m in re.finditer(
        r"(?:(?:const|let|var)\s+|,\s*)([A-Za-z_]\w*)\s*=\s*((?:base|PC|Pc|co)\([^()]*\))\s*[,;\n]",
        src,
    ):  # const B = base(c)
        defs.append((m.start(), m.group(1), "${" + m.group(2) + "}"))
    for m in re.finditer(
        r"(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*\(\s*\w+\s*\)\s*=>\s*`", src
    ):  # const PC = (c) => `/x/${c.id}`
        i = m.end() - 1
        t, _ = read_template(src, i)
        defs.append((m.start(), m.group(1), t))
    for m in re.finditer(
        r"function\s+([A-Za-z_]\w*)\s*\(\s*\w+\s*\)\s*\{\s*return\s*`", src
    ):
        i = m.end() - 1
        t, _ = read_template(src, i)
        defs.append((m.start(), m.group(1), t))
    return sorted(defs)


def aliases_at(defs, pos):
    out = {}
    for p, n, t in defs:
        if p < pos:
            out[n] = t
    return out


TABLE_FILES = {
    "view-batch54.js": None,
    "view-batch55.js": "export function platformActions",
}  # action tables: file -> where the company-less (platform) part begins


def table_calls(name, src):
    """Batch 55: the 'More actions' / 'More tools' screens describe each call as a table row (method: "POST", path: (b) => `/x/${b.id}/y`) and send it through one
    function, so no api.post(...) call site names the route. Read the rows as call sites: company rows live under /companies/{p}, platform rows do not."""
    out, cut = [], src.find(TABLE_FILES[name]) if TABLE_FILES[name] else -1
    for m in re.finditer(
        r'method:\s*"(GET|POST|PUT|PATCH|DELETE)",\s*path:\s*\([^)]*\)\s*=>\s*(`|"|\')',
        src,
    ):
        i = m.end() - 1
        t, _ = read_template(src, i) if src[i] == "`" else read_string(src, i)
        t = normalise(t.split("?")[0], {})
        base = "" if (cut >= 0 and m.start() > cut) else "/companies/{p}"
        out.append(
            dict(
                file=name,
                line=src.count("\n", 0, m.start()) + 1,
                method=m.group(1),
                path=(t if t.startswith("/integration") else base + t),
                partial=False,
            )
        )
    return out


def static_scan():
    calls, unresolved, literals = [], [], collections.defaultdict(set)
    for f in sorted(glob.glob(os.path.join(APP, "*.js"))):
        src, name = open(f, encoding="utf-8").read(), os.path.basename(f)
        defs = find_aliases(src)
        if name in TABLE_FILES:
            calls.extend(table_calls(name, src))
        line = lambda pos: src.count("\n", 0, pos) + 1
        for m in re.finditer(
            r"(?<![\w$.])(?:api\.)?(get|post|put|patch|del|listAll|blob|text|request)\(",
            src,
        ):
            fn = m.group(1)
            if fn in ("get", "text") and not m.group(0).startswith("api."):
                continue  # bare get()/text() are Map.get / DOM helpers
            if (
                fn == "request"
                and not m.group(0).startswith("api.")
                and name != "api.js"
            ):
                continue
            if fn == "request":
                mm = re.match(r"\s*[\"'](\w+)[\"']\s*,", src[m.end() :])
                if not mm:
                    unresolved.append(
                        (
                            name,
                            line(m.start()),
                            "request(" + src[m.end() : m.end() + 40].split("\n")[0],
                        )
                    )
                    continue
                verb, k = mm.group(1).upper(), m.end() + mm.end()
            else:
                verb, k = VERBS[fn], m.end()
            kind, t, e = first_arg(src, k)
            al = aliases_at(defs, m.start())
            if kind == "expr":
                if re.fullmatch(r"[A-Za-z_]\w*(\(.*\))?", t) and (
                    t.split("(")[0] in al
                ):
                    t = "${" + t + "}"
                    kind = "lit"
                else:
                    if name != "api.js":
                        unresolved.append((name, line(m.start()), f"{fn}({t[:60]}"))
                    continue
            p = normalise(t, al)
            p = p.split("?")[0]
            if not p.startswith("/") and not m.group(0).startswith(
                "api."
            ):  # a local wrapper: const post = (p, b) => api.post(`${base(c)}/${p}`, b)
                p = "/companies/{p}/" + p
            if (
                not p.startswith("/") or "{p}{p}" in p
            ):  # a path assembled from two computed parts: length unknown
                if name != "api.js":
                    unresolved.append((name, line(m.start()), f"{fn}({t[:60]}"))
                continue
            calls.append(
                dict(
                    file=name,
                    line=line(m.start()),
                    method=verb,
                    path=p,
                    partial=(kind == "concat"),
                )
            )
        for m in re.finditer(
            r"(`|\"|')(/[a-z][\w/${}.()\-]*)", src
        ):  # any literal that starts like an API path
            i = m.start()
            t, _ = read_template(src, i) if src[i] == "`" else read_string(src, i)
            p = normalise(t, aliases_at(defs, m.start())).split("?")[0]
            if re.match(r"^/[a-z][\w\-]*(/|$)", p):
                literals[p].add(name)
    return calls, unresolved, literals


def seg_match(call_path, route_path):
    """Segment-wise: a route {param} accepts anything; a call-side {p} (a value the screen computes) accepts a route literal or a param."""
    a, b = call_path.strip("/").split("/"), route_path.strip("/").split("/")
    if len(a) != len(b):
        return False
    return all(
        x == y
        or re.fullmatch(r"\{[^}]+\}[\w.\-]*", y)
        or x == "{p}"
        or (
            x.startswith("{p}") and y.startswith("{") and x[3:] == y[y.index("}") + 1 :]
        )
        for x, y in zip(a, b)
    )


def route_for(routes, method, path):
    hits = [r for r in routes if seg_match(path, r["path"])]
    exact = sorted(
        (r for r in hits if r["method"] == method), key=lambda r: r["path"].count("{")
    )  # batch 57: a literal segment beats a {parameter}, as the server does
    return (exact[0] if exact else None), hits


def api_path(p):
    return p if p.startswith("/integration/") else "/api/v1" + p


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trace")
    ap.add_argument("--json")
    ap.add_argument("--md")
    a = ap.parse_args()
    routes = load_routes()
    calls, unresolved, literals = static_scan()
    res = dict(routes=len(routes))
    # --- static: frontend call -> route
    broken, wrong_method, strong = [], [], collections.defaultdict(set)
    for c in calls:
        full = api_path(c["path"])
        if c["partial"]:
            full = full + "{p}"  # `/a/` + id : stands for one more segment
        r, hits = route_for(routes, c["method"], full)
        if r:
            strong[(r["method"], r["path"])].add(f"{c['file']}:{c['line']}")
        elif hits:
            wrong_method.append(dict(c, allowed=sorted({h["method"] for h in hits})))
        else:
            broken.append(c)
    res["static_calls"] = len(calls)
    res["static_unresolved"] = [f"{f}:{l} {s}" for f, l, s in unresolved]
    res["static_no_route"] = broken
    res["static_wrong_method"] = wrong_method
    weak = set()
    for p in literals:
        for r in routes:
            if seg_match(api_path(p), r["path"]) or seg_match(
                api_path(p) + "/{p}", r["path"]
            ):
                weak.add((r["method"], r["path"]))
    # --- dynamic
    dyn = collections.defaultdict(list)
    dyn_bad = []
    if a.trace and os.path.exists(a.trace):
        rows = [json.loads(l) for l in open(a.trace) if l.strip()]
        br = [
            x
            for x in rows
            if x["src"] == "browser"
            and (x["path"].startswith("/api/") or x["path"].startswith("/integration/"))
        ]
        for x in br:
            if x["route"] is None:
                dyn_bad.append(x)
            else:
                dyn[(x["m"], x["route"])].append(x)
        res["trace_rows"], res["browser_calls"] = len(rows), len(br)
        res["browser_no_route"] = [
            dict(m=x["m"], path=x["path"], status=x["status"], err=x["err"])
            for x in dyn_bad
        ]
        res["browser_server_errors"] = [
            dict(
                m=x["m"],
                route=x["route"],
                path=x["path"],
                status=x["status"],
                err=x["err"],
            )
            for x in br
            if (x["status"] or 0) >= 500
        ]
        py = collections.defaultdict(int)
        for x in rows:
            if x["src"] == "python" and x["route"]:
                py[(x["m"], x["route"])] += 1
        res["python_only_hits"] = sum(1 for k in py)
    # --- backend: classify each route
    cls = collections.defaultdict(list)
    for r in routes:
        key = (r["method"], r["path"])
        browser, stat, weakref = key in dyn, key in strong, key in weak
        if r["auth"] in ("apikey", "portal"):
            c = "external-api (key/portal-signed; not a screen's job)"
        elif r["auth"] == "public" and not (browser or stat or weakref):
            c = "public, no screen"
        elif browser:
            c = "exercised by browser"
        elif stat:
            c = "frontend call site, not exercised"
        elif weakref:
            c = "frontend path literal only"
        else:
            c = "NO FRONTEND REFERENCE"
        cls[c].append(r)
    res["backend"] = {k: len(v) for k, v in cls.items()}
    res["unreferenced"] = [
        dict(
            method=r["method"],
            path=r["path"],
            tag=r["tag"],
            summary=r["summary"],
            auth=r["auth"],
        )
        for r in cls.get("NO FRONTEND REFERENCE", [])
    ]
    res["not_exercised"] = [
        dict(
            method=r["method"],
            path=r["path"],
            tag=r["tag"],
            where=sorted(strong[(r["method"], r["path"])])[:2],
        )
        for r in cls.get("frontend call site, not exercised", [])
    ]
    res["literal_only"] = [
        dict(method=r["method"], path=r["path"], tag=r["tag"])
        for r in cls.get("frontend path literal only", [])
    ]
    if a.json:
        json.dump(res, open(a.json, "w"), indent=1, default=str)
    s = {
        k: (len(v) if isinstance(v, list) else v)
        for k, v in res.items()
        if k != "backend"
    }
    print(json.dumps(dict(summary=s, backend=res["backend"]), indent=1))
    hard = bool(
        broken
        or wrong_method
        or res.get("browser_no_route")
        or res.get("browser_server_errors")
    )
    return 1 if hard else 0


if __name__ == "__main__":
    sys.exit(main())
