"""Batch 26 - API020 API documentation. The OpenAPI 3.0 document and the human-readable /docs page are both generated from the route
table (vbl/api/routes.py), so a route that exists is documented and a documented route exists; tests/test_batch26_http.py checks both
directions against the live server."""

import html
import re
from ..api_version import (
    CURRENT_API_VERSION,
    DEPRECATED_VERSIONS,
    SUPPORTED_API_VERSIONS,
)

# a body field typed `object` accepts any JSON value, so it gets an empty (unconstrained) schema
_TYPES = {str: "string", int: "integer", bool: "boolean", dict: "object", list: "array"}
_PARAM = re.compile(r"\{([^}]+)\}")
STATUS_TEXT = {
    "401": "Not signed in, bad credentials, expired or revoked session",
    "403": "Signed in but not permitted (or session limited to MFA enrolment)",
    "404": "Not found (also returned for records of another institution)",
    "409": "Conflicts with the current state",
    "422": "Validation failed",
    "429": "Rate limit exceeded",
    "500": "Unexpected error (logged; details are not returned)",
}


def build_openapi(routes):
    paths, tags = {}, []
    for r in routes:
        if r["tag"] not in tags:
            tags.append(r["tag"])
        params = [
            {"name": n, "in": "path", "required": True, "schema": {"type": "string"}}
            for n in _PARAM.findall(r["path"])
        ]
        params += [
            {"name": q, "in": "query", "required": False, "schema": {"type": "string"}}
            for q in r["query"]
        ]
        op = {
            "summary": r["summary"],
            "tags": [r["tag"]],
            "operationId": r["handler"].__name__,
            "parameters": params,
            "responses": {},
        }
        if r["doc"]:
            op["description"] = r["doc"]
        if r["auth"] == "user":
            op["security"] = [{"bearerAuth": []}]
            if r["allow_limited"]:
                op["x-allowed-for-limited-session"] = True
        elif r["auth"] in ("apikey", "any"):
            op["security"] = (
                [{"apiKeyAuth": []}]
                if r["auth"] == "apikey"
                else [{"bearerAuth": []}, {"apiKeyAuth": []}]
            )
            op["x-required-scope"] = r["scope"]
        else:
            op["security"] = []
        b = r["body"]
        if b == "object":
            op["requestBody"] = {
                "required": False,
                "content": {
                    "application/json": {
                        "schema": {"type": "object", "additionalProperties": True}
                    }
                },
            }
        elif b:
            op["requestBody"] = {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": {
                            "type": "object",
                            "required": [k for k, (_, req) in b.items() if req],
                            "properties": {
                                k: ({"type": _TYPES[t]} if t in _TYPES else {})
                                for k, (t, _) in b.items()
                            },
                        }
                    }
                },
            }
        elif r["raw_body"]:
            op["requestBody"] = {
                "required": False,
                "content": {"application/json": {"schema": {"type": "object"}}},
            }
        ok = {"description": "OK"}
        if r["response"] == "pdf":
            ok["content"] = {
                "application/pdf": {"schema": {"type": "string", "format": "binary"}}
            }
        elif r["response"] == "file":
            ok["content"] = {
                "application/octet-stream": {
                    "schema": {"type": "string", "format": "binary"}
                }
            }
        elif r["response"] == "html":
            ok["content"] = {"text/html": {"schema": {"type": "string"}}}
        elif r["response"] == "text":
            ok["content"] = {"text/plain": {"schema": {"type": "string"}}}
        elif r["response"] in ("csv", "ics"):
            ok["content"] = {
                "text/csv" if r["response"] == "csv" else "text/calendar": {
                    "schema": {"type": "string"}
                }
            }
        else:
            ok["content"] = {"application/json": {"schema": {}}}
        op["responses"]["200"] = ok
        if r["auth"] != "public" or b:
            for code, text in STATUS_TEXT.items():
                if (
                    code in ("401", "403")
                    and r["auth"] == "public"
                    and not r["path"].endswith("/login")
                    and "sso" not in r["path"]
                    and "webhook" not in r["path"]
                ):
                    continue
                op["responses"][code] = {
                    "description": text,
                    "content": {
                        "application/json": {
                            "schema": {"$ref": "#/components/schemas/Error"}
                        }
                    },
                }
        paths.setdefault(_PARAM.sub(lambda m: "{" + m.group(1) + "}", r["path"]), {})[
            r["method"].lower()
        ] = op
    return {
        "openapi": "3.0.3",
        "info": {
            "title": "Virtual Business Lab API",
            "version": CURRENT_API_VERSION,
            "description": "Business Management & Accountancy training platform. Versioned by path (/api/v1); every response carries X-API-Version. "
            "All money is integer minor units. Authorization is enforced by the domain services, not by this layer.",
        },
        "x-supported-versions": list(SUPPORTED_API_VERSIONS),
        "x-deprecated-versions": dict(DEPRECATED_VERSIONS),
        "tags": [{"name": t} for t in tags],
        "paths": paths,
        "components": {
            "securitySchemes": {
                "bearerAuth": {"type": "http", "scheme": "bearer"},
                "apiKeyAuth": {"type": "apiKey", "in": "header", "name": "X-API-Key"},
            },
            "schemas": {
                "Error": {
                    "type": "object",
                    "required": ["error", "detail"],
                    "properties": {
                        "error": {"type": "string"},
                        "detail": {"type": "string"},
                        "request_id": {"type": "string"},
                    },
                }
            },
        },
    }


def render_html(doc):
    rows = []
    for path, ops in sorted(doc["paths"].items()):
        for method, op in ops.items():
            sec = (
                "bearer"
                if op["security"] == [{"bearerAuth": []}]
                else "bearer or API key " + op.get("x-required-scope", "")
                if len(op["security"]) == 2
                else ("API key: " + op.get("x-required-scope", ""))
                if op["security"]
                else "public"
            )
            rows.append(
                f"<tr><td><code>{method.upper()}</code></td><td><code>{html.escape(path)}</code></td><td>{html.escape(op['summary'])}</td><td>{html.escape(sec)}</td></tr>"
            )
    return (
        '<!doctype html><html lang="en"><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Virtual Business Lab API</title>'
        "<style>body{font:14px system-ui;margin:1.5rem;max-width:1100px;color:#1a1a2e}td,th{padding:4px 10px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}"
        "table{border-collapse:collapse;width:100%}.scroll{overflow-x:auto}a{color:#0b4fb3}</style></head><body><main>"
        f"<h1>{html.escape(doc['info']['title'])} <small>{html.escape(doc['info']['version'])}</small></h1><p>{html.escape(doc['info']['description'])}</p>"
        "<p>Machine-readable: <a href='/api/v1/openapi.json'>/api/v1/openapi.json</a></p>"
        "<div class=scroll role=region aria-label='API routes' tabindex=0><table><caption>Routes, authentication and summary</caption>"
        "<tr><th scope=col>Method</th><th scope=col>Path</th><th scope=col>Summary</th><th scope=col>Auth</th></tr>"
        + "".join(rows)
        + "</table></div></main></body></html>"
    )
