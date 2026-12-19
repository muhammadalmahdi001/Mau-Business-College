"""API call tracer (batch 54). Loaded automatically in every Python process (the browser suites spawn child processes) when
tools/api_trace is on PYTHONPATH and VBL_API_TRACE names a JSONL file. It wraps whatever WSGI app is handed to wsgiref's make_server and
appends one line per HTTP request: method, concrete path, matched route pattern, status, who made it (browser vs python test seeding),
the JSON body's top-level keys, and for failures the error name and detail. Nothing in the product code is changed or imported by this."""

import json, os, sys

_OUT = os.environ.get("VBL_API_TRACE")
if _OUT:
    import wsgiref.simple_server as _ws

    _orig = _ws.make_server

    def _wrap(app):
        def traced(environ, start_response):
            cap = {}

            def sr(status, headers, exc=None):
                cap["status"] = int(status.split()[0])
                return (
                    start_response(status, headers, exc)
                    if exc
                    else start_response(status, headers)
                )

            body_keys = None
            try:
                if (
                    environ.get("REQUEST_METHOD") in ("POST", "PUT", "PATCH", "DELETE")
                    and int(environ.get("CONTENT_LENGTH") or 0) > 0
                    and "json" in (environ.get("CONTENT_TYPE") or "").lower()
                ):
                    import io

                    raw = environ["wsgi.input"].read(int(environ["CONTENT_LENGTH"]))
                    environ["wsgi.input"] = io.BytesIO(raw)
                    j = json.loads(raw.decode("utf-8", "replace"))
                    body_keys = sorted(j) if isinstance(j, dict) else type(j).__name__
            except Exception:
                body_keys = "?"
            out = app(environ, sr)
            try:
                method, path = (
                    environ.get("REQUEST_METHOD"),
                    environ.get("PATH_INFO") or "/",
                )
                pattern = None
                if hasattr(app, "_match"):
                    p = path.rstrip("/") if len(path) > 1 else path
                    try:
                        if p.startswith("/api/"):
                            from vbl import api_version

                            _, p = api_version.resolve(
                                p, environ.get("HTTP_ACCEPT_VERSION")
                            )
                        pattern = app._match(method, p)[0]["path"]
                    except Exception as e:
                        pattern = None
                err = None
                if cap.get("status", 200) >= 400:
                    try:
                        j = json.loads(b"".join(out).decode())
                        err = [j.get("error"), str(j.get("detail"))[:160]]
                    except Exception:
                        err = ["?", ""]
                ua = environ.get("HTTP_USER_AGENT", "")
                rec = dict(
                    m=method,
                    path=path,
                    q=environ.get("QUERY_STRING", ""),
                    route=pattern,
                    status=cap.get("status"),
                    src="browser" if ("Chrome" in ua or "Mozilla" in ua) else "python",
                    body=body_keys,
                    err=err,
                    pid=os.getpid(),
                    argv=os.path.basename(sys.argv[0]) if sys.argv else "",
                )
                with open(_OUT, "a") as f:
                    f.write(json.dumps(rec) + "\n")
            except Exception:
                pass
            return out

        return traced

    def make_server(host, port, app, *a, **k):
        return (
            _orig(host, port, _wrap(app), *a, **k)
            if hasattr(app, "_match")
            else _orig(host, port, app, *a, **k)
        )

    _ws.make_server = make_server
