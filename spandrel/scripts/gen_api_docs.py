#!/usr/bin/env python3
"""Generates docs/API.md from the live route table (single source of truth)."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from silas.api.app import SERVICE_ROUTERS

lines = ["# SILAS REST API (v1)", "", "Base path `/api/v1`. All routes except those marked *public* require `Authorization: Bearer <token>` (obtain via `POST /auth/portal` with a MAU portal SSO assertion) "
         "or the `X-MAU-Portal-Assertion` header. Responses: `{\"data\": ..., \"meta\": {request_id, elapsed_ms}}`; errors: `{\"error\": {code, message, detail, request_id}}`. "
         "Streaming endpoints use Server-Sent Events. Each service can run standalone; the gateway routes by path prefix.", ""]
for svc, router in SERVICE_ROUTERS.items():
    lines += [f"## {svc} service", "", "| Method | Path | Auth | Permission | Feature codes | Notes |", "|---|---|---|---|---|---|"]
    for r in router.routes:
        o = r.opts
        lines.append(f"| {r.method} | `{r.pattern}` | {'**public**' if not r.auth else 'bearer'} | {o.get('permission', '-')} | {', '.join(o.get('codes', [])) or '-'} | {o.get('summary', '')} |")
    lines.append("")
open(os.path.join(ROOT, "docs", "API.md"), "w").write("\n".join(lines))
print("docs/API.md:", sum(len(r.routes) for r in SERVICE_ROUTERS.values()), "routes")
