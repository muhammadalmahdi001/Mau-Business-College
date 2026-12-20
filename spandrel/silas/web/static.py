"""Serves the built web interface next to the API.

Anything under /api or /health goes to the API. Every other GET is answered from ``web/dist``; unknown paths
fall back to index.html so that links such as /research/abc open the right screen after a refresh.
"""
from __future__ import annotations

import gzip
import hashlib
import mimetypes
import os
from pathlib import Path

DIST = Path(__file__).resolve().parent / "dist"
API_PREFIXES = ("/api/", "/health", "/metrics")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")
_COMPRESSIBLE = (".js", ".css", ".html", ".svg", ".json", ".map")


class StaticFront:
    def __init__(self, api_app, root: Path | str | None = None):
        self.api = api_app
        self.root = Path(root or os.environ.get("SILAS_WEB_ROOT") or DIST).resolve()
        self._cache: dict[str, tuple[bytes, str, str, float]] = {}

    @property
    def available(self) -> bool:
        return (self.root / "index.html").is_file()

    def _load(self, path: Path):
        st = path.stat()
        hit = self._cache.get(str(path))
        if hit and hit[3] == st.st_mtime:
            return hit
        data = path.read_bytes()
        etag = '"' + hashlib.sha256(data).hexdigest()[:20] + '"'
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype += "; charset=utf-8"
        hit = (data, etag, ctype, st.st_mtime)
        self._cache[str(path)] = hit
        return hit

    def _resolve(self, rel: str) -> Path:
        p = (self.root / rel.lstrip("/")).resolve()
        if self.root not in p.parents and p != self.root:
            return self.root / "index.html"
        if p.is_file():
            return p
        if rel.startswith("/assets/") or Path(rel).suffix:
            return Path("")
        return self.root / "index.html"

    def __call__(self, environ, start_response):
        path = environ.get("PATH_INFO", "/")
        method = environ.get("REQUEST_METHOD", "GET")
        if path.startswith(API_PREFIXES) or method not in ("GET", "HEAD") or not self.available:
            return self.api(environ, start_response)
        target = self._resolve(path)
        if not target.name:
            start_response("404 Not Found", [("Content-Type", "text/plain; charset=utf-8")])
            return [b"Not found"]
        data, etag, ctype, _ = self._load(target)
        immutable = "/assets/" in path
        headers = [("Content-Type", ctype), ("ETag", etag),
                   ("Cache-Control", "public, max-age=31536000, immutable" if immutable else "no-cache"),
                   ("X-Content-Type-Options", "nosniff")]
        if target.name == "index.html":
            headers += [("X-Frame-Options", "DENY"), ("Referrer-Policy", "same-origin")]
        if environ.get("HTTP_IF_NONE_MATCH") == etag:
            start_response("304 Not Modified", headers)
            return [b""]
        if target.suffix in _COMPRESSIBLE and "gzip" in environ.get("HTTP_ACCEPT_ENCODING", "") and len(data) > 800:
            data = gzip.compress(data, 6)
            headers += [("Content-Encoding", "gzip"), ("Vary", "Accept-Encoding")]
        headers.append(("Content-Length", str(len(data))))
        start_response("200 OK", headers)
        return [b"" if method == "HEAD" else data]
