"""Batch 55: drive EVERY route in the route table over real HTTP with a body built from its declared schema.

What it proves: no route answers 5xx, none is missing (404 with the router's "no such route" wording, 405), and every refusal is
an error envelope with words. What it does not prove: business outcomes. Those are in tests/test_batch55_success.py.

    cd backend && python3 tools/route_sweep.py [--json out.json] [--fail-fast]

Order: GET, then POST/PUT/PATCH, then DELETE, so deleting something cannot hide a later route. Ids come from the list routes of a
fresh demo institution; a path parameter that cannot be resolved gets a made-up id (the route must then answer a clean 404/422).
"""

import argparse, collections, json, os, re, sys, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, os.path.join(HERE, "..", "tests"))
os.environ.setdefault("VBL_SECRET", "sweep-secret-not-for-production")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
os.environ.setdefault("VBL_WEBHOOK_ALLOW_HTTP", "1")
os.environ.setdefault(
    "VBL_USER_RATE", "100000"
)  # the sweep is a load of its own; the limiter is tested in test_batch55_security

# paths the sweep must not call for real (they would block on a network or end the session being used)
SKIP_PATHS = (
    "/revoke-sessions",
    "/change-password",
    "/users/{user_id}/active",
    "/users/{user_id}/reset-password",
    "/security/devices",
    "/auth/logout",
    "/auth/refresh",
    "/auth/oidc/",
    "/lti/",
    "/payments/callback",
    "/integration/v1/webhooks/portal",
    "/integration/v1/sso",
    "/app",
    "/lab",
    "/api/v1/docs",
    "/api/v1/openapi.json",
)
ROLES = ("student", "admin", "trainer", "assessor", "root")
TODAY = "2026-10-20"


def singular(w):
    w = w.replace("-", "_")
    for a, b in (("ies", "y"), ("ses", "s"), ("s", "")):
        if w.endswith(a) and len(w) > len(a) + 1:
            return w[: -len(a)] + b
    return w


def value_for(name, typ, ids):
    n = name.lower()
    if typ is bool:
        return True
    if typ is int:
        if n.endswith("_bp"):
            return 1000
        if n in ("year",):
            return 2026
        return 100 if n.endswith("minor") else 1
    if typ is float:
        return 1.0
    if typ is list:
        return []
    if typ is dict:
        return {}
    if n in ids:
        return ids[n]
    if n.endswith("_id") and n[:-3] + "_id" in ids:
        return ids[n]
    if "date" in n or n in (
        "as_of",
        "as_at",
        "on_date",
        "period_end",
        "period_start",
        "start",
        "end",
    ):
        return TODAY
    if n.endswith("email"):
        return "someone@demo.test"
    if n.endswith("password"):
        return "Str0ngPassw0rd!x"
    if n.endswith("_id") or n == "id":
        return ids.get(n, "unknown-id")
    if "account" in n or n.endswith("_code") or n == "code":
        return "1000"
    if n in ("status",):
        return "ACTIVE"
    return "sample"


def run(fail_fast=False, quiet=False):
    from http_harness import Harness

    h = Harness()
    import vbl.api.wsgi  # noqa: F401
    from vbl.api.routes import ROUTES

    cid = h.cid
    ids = {
        "company_id": cid,
        "institution_id": h.inst
        if isinstance(h.inst, str)
        else getattr(h.inst, "id", None) or str(h.inst),
    }
    for role in ("student", "admin", "trainer", "assessor", "root"):
        u = h.w.get(role)
        if u is not None and getattr(u, "user_id", None):
            ids.setdefault(role + "_id", u.user_id)
    ids["student_id"] = h.w["student"].user_id
    ids["user_id"] = ids["student_id"]

    def pool():
        """Harvest one real id per path parameter from the list routes."""
        for r in ROUTES:
            if r["method"] != "GET" or r["auth"] not in ("user", "any"):
                continue
            params = re.findall(r"\{(\w+)\}", r["path"])
            if [p for p in params if p != "company_id"]:
                continue
            last = r["path"].rstrip("/").split("/")[-1]
            want = singular(last) + "_id"
            if want in ids:
                continue
            p = r["path"].replace("{company_id}", cid).replace("/api/v1", "")
            for who in ("student", "admin"):
                code, body = h.api("GET", p, None, who)
                if code != 200:
                    continue
                rows = (
                    body.get("items")
                    if isinstance(body, dict) and isinstance(body.get("items"), list)
                    else (body if isinstance(body, list) else None)
                )
                if rows and isinstance(rows[0], dict) and rows[0].get("id"):
                    ids[want] = rows[0]["id"]
                    break

    pool()
    ids.setdefault("institution_code", "DEMO")
    order = {"GET": 0, "POST": 1, "PUT": 2, "PATCH": 2, "DELETE": 3}
    todo = sorted(
        [
            r
            for r in ROUTES
            if not any(s in r["path"] for s in SKIP_PATHS)
            and r["auth"] in ("user", "any", "public")
        ],
        key=lambda r: order[r["method"]],
    )
    stats = collections.Counter()
    bad = []
    seen = []
    for r in todo:
        path = r["path"].replace("/api/v1", "", 1)
        path = re.sub(
            r"\{(\w+)\}",
            lambda m: urllib.parse.quote(
                str(
                    ids.get(m.group(1))
                    or ids.get(m.group(1).replace("{", ""))
                    or "unknown-id"
                ),
                safe="",
            ),
            path,
        )
        if r["query"]:
            q = {
                k: value_for(k, str, ids)
                for k in r["query"]
                if k
                in (
                    "code",
                    "q",
                    "year",
                    "from_date",
                    "to_date",
                    "as_of",
                    "as_at",
                    "on_date",
                    "document_type",
                    "amount_minor",
                    "approver_role",
                    "employee_id",
                    "party_id",
                    "account_code",
                )
            }
            if "year" in q:
                q["year"] = "2026"
            if "amount_minor" in q:
                q["amount_minor"] = "1000"
            if "approver_role" in q:
                q["approver_role"] = "trainer"
            if q:
                path += "?" + urllib.parse.urlencode(q)
        body = None
        if r["method"] in ("POST", "PUT", "PATCH", "DELETE") and r["body"] is not None:
            body = (
                {}
                if r["body"] == "object"
                else {
                    k: value_for(k, t, ids) for k, (t, req) in r["body"].items() if req
                }
            )
        elif r["method"] in ("POST", "PUT", "PATCH"):
            body = {}
        who = None if r["auth"] == "public" else "student"
        results = []
        for who in [None] if r["auth"] == "public" else ROLES:
            code, resp = h.api(r["method"], path, body, who)
            results.append((who, code, resp))
            if code < 400:
                break
            if code in (401,) or code >= 500:
                break
        wins = [x for x in results if x[1] < 400]
        informative = [x for x in results if x[1] not in (401, 403)]
        who, code, resp = (wins or informative or results)[0]
        key = "%s %s" % (r["method"], r["path"])
        stats["routes"] += 1
        text = (
            resp.decode("utf-8", "replace")
            if isinstance(resp, (bytes, bytearray))
            else json.dumps(resp)
        )
        problem = None
        if code >= 500:
            problem = "5xx"
        elif code == 405:
            problem = "405"
        elif (
            code == 404
            and isinstance(resp, dict)
            and "no such route" in json.dumps(resp).lower()
        ):
            problem = "route missing"
        elif (
            code >= 400
            and isinstance(resp, dict)
            and not (resp.get("error") or resp.get("message") or resp.get("detail"))
        ):
            problem = "refusal without words"
        elif (
            code >= 400
            and not isinstance(resp, dict)
            and "html" not in text[:200].lower()
            and r["response"] == "json"
        ):
            problem = "refusal not JSON"
        stats[
            "2xx"
            if code < 300
            else ("3xx" if code < 400 else ("4xx" if code < 500 else "5xx"))
        ] += 1
        seen.append((key, code, who, text[:200]))
        if problem:
            bad.append(
                dict(
                    route=key,
                    status=code,
                    role=who,
                    problem=problem,
                    sent=body,
                    answer=text[:300],
                )
            )
            if fail_fast:
                break
    h.close()
    return dict(
        total_routes=len(ROUTES),
        driven=stats["routes"],
        skipped=len(ROUTES) - stats["routes"],
        by_status={k: v for k, v in stats.items() if k != "routes"},
        problems=bad,
        seen=seen,
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--json")
    ap.add_argument("--fail-fast", action="store_true")
    a = ap.parse_args()
    out = run(a.fail_fast)
    print(
        "routes %d, driven %d, skipped %d, statuses %s, problems %d"
        % (
            out["total_routes"],
            out["driven"],
            out["skipped"],
            out["by_status"],
            len(out["problems"]),
        )
    )
    for p in out["problems"][:80]:
        print(" ", p["problem"], p["status"], p["route"], "|", p["answer"][:140])
    if a.json:
        json.dump(out, open(a.json, "w"), indent=1, default=str)
    sys.exit(1 if out["problems"] else 0)
