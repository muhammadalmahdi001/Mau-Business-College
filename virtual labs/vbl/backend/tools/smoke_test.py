#!/usr/bin/env python3
"""TE020 production smoke test: a few seconds of read-only checks against a RUNNING deployment, safe to run after every release.
    python3 tools/smoke_test.py --base https://lab.example.org [--email smoke@x --password ... | env VBL_SMOKE_EMAIL / VBL_SMOKE_PASSWORD] [--cafile ca.pem] [--require-https]
Without credentials only the public checks run (and the report says the sign-in checks were skipped, which is a failure with --strict).
It never creates or changes data: sign-in, /auth/me, one read, sign-out. Exit status 0 = all checks passed, 1 = at least one failed."""

import argparse, json, os, ssl, sys, urllib.error, urllib.request


def _call(base, method, path, ctx, body=None, token=None, timeout=15):
    h = {"Accept": "application/json"}
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    if token:
        h["Authorization"] = "Bearer " + token
    try:
        r = urllib.request.urlopen(
            urllib.request.Request(base + path, data=data, method=method, headers=h),
            timeout=timeout,
            context=ctx,
        )
        code, hd, payload = r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        code, hd, payload = e.code, e.headers, e.read()
    try:
        parsed = (
            json.loads(payload)
            if "json" in hd.get("Content-Type", "") and payload
            else payload
        )
    except ValueError:
        parsed = payload
    return code, parsed, hd


def run(
    base, email=None, password=None, cafile=None, require_https=False, strict=False
):
    base = base.rstrip("/")
    ctx = (
        ssl.create_default_context(cafile=cafile) if base.startswith("https") else None
    )
    out = []

    def check(name, fn):
        try:
            ok, detail = fn()
        except Exception as e:  # noqa: BLE001 - a smoke test reports, never crashes
            ok, detail = False, f"{type(e).__name__}: {e}"
        out.append((name, bool(ok), detail))
        return ok

    def health():
        c, b, h = _call(base, "GET", "/api/v1/health", ctx)
        return c == 200 and b.get("status") == "ok" and b.get(
            "database"
        ) == "ok", f"{c} {b}"

    def versions():
        c, b, _ = _call(base, "GET", "/api/v1/versions", ctx)
        return c == 200 and b["current"] in b[
            "supported"
        ], f"{c} current={b.get('current') if isinstance(b, dict) else b}"

    def openapi():
        c, b, _ = _call(base, "GET", "/api/v1/openapi.json", ctx)
        return c == 200 and len(
            b.get("paths", {})
        ) > 50, f"{c} paths={len(b.get('paths', {})) if isinstance(b, dict) else '?'}"

    def headers():
        _, _, h = _call(base, "GET", "/api/v1/health", ctx)
        miss = [
            k
            for k in (
                "X-Content-Type-Options",
                "X-Request-Id",
                "X-API-Version",
                "Cache-Control",
                "X-Frame-Options",
            )
            if k not in h
        ]
        return not miss, "missing " + ",".join(miss) if miss else "present"

    def anon_refused():
        c, _, _ = _call(base, "GET", "/api/v1/companies", ctx)
        return c == 401, f"{c} (expected 401)"

    def bad_login():
        c, b, _ = _call(
            base,
            "POST",
            "/api/v1/auth/login",
            ctx,
            {"email": "smoke-nobody@invalid.test", "password": "x"},
        )
        return c == 401, f"{c} (expected 401, never 500)"

    def tls():
        if not base.startswith("https"):
            return not require_https, "plain http" + (
                " (--require-https)" if require_https else " (allowed)"
            )
        _, _, h = _call(base, "GET", "/api/v1/health", ctx)
        return "Strict-Transport-Security" in h, "HSTS " + (
            "present" if "Strict-Transport-Security" in h else "missing"
        )

    def docs():
        c, _, h = _call(base, "GET", "/api/v1/docs", ctx)
        return c == 200 and h.get("Content-Type", "").startswith("text/html"), str(c)

    for n, f in (
        ("health", health),
        ("versions", versions),
        ("openapi", openapi),
        ("security headers", headers),
        ("anonymous refused", anon_refused),
        ("bad login is 401", bad_login),
        ("transport security", tls),
        ("docs page", docs),
    ):
        check(n, f)
    if email and password:
        tok = {}

        def login():
            c, b, _ = _call(
                base,
                "POST",
                "/api/v1/auth/login",
                ctx,
                {"email": email, "password": password},
            )
            if c == 200 and not b.get("limited"):
                tok["t"] = b["token"]
            return c == 200 and not b.get("limited"), f"{c}" + (
                " limited session: MFA enrolment pending"
                if isinstance(b, dict) and b.get("limited")
                else ""
            )

        if check("sign in", login):
            check(
                "me",
                lambda: (
                    lambda r: (
                        r[0] == 200 and bool(r[1].get("role")),
                        f"{r[0]} role={r[1].get('role') if isinstance(r[1], dict) else '?'}",
                    )
                )(_call(base, "GET", "/api/v1/auth/me", ctx, token=tok["t"])),
            )
            check(
                "read a list",
                lambda: (lambda r: (r[0] == 200 and "items" in r[1], str(r[0])))(
                    _call(base, "GET", "/api/v1/companies?limit=1", ctx, token=tok["t"])
                ),
            )
            check(
                "sign out",
                lambda: (lambda r: (r[0] == 200, str(r[0])))(
                    _call(base, "POST", "/api/v1/auth/logout", ctx, token=tok["t"])
                ),
            )
    elif strict:
        out.append(("sign in", False, "no credentials supplied (--strict)"))
    else:
        out.append(("sign in checks", True, "skipped: no credentials supplied"))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--base", required=True)
    ap.add_argument("--email", default=os.environ.get("VBL_SMOKE_EMAIL"))
    ap.add_argument("--password", default=os.environ.get("VBL_SMOKE_PASSWORD"))
    ap.add_argument("--cafile")
    ap.add_argument("--require-https", action="store_true")
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args()
    res = run(a.base, a.email, a.password, a.cafile, a.require_https, a.strict)
    for n, ok, d in res:
        print(f"{'PASS' if ok else 'FAIL'}  {n:22} {d}")
    sys.exit(0 if all(ok for _, ok, _ in res) else 1)


if __name__ == "__main__":
    main()
