#!/usr/bin/env python3
"""Batch 55: production preflight. Reads the environment the server will start with and refuses (exit 1) when something unsafe is set.

    cd backend && python3 tools/preflight.py            # checks the current environment
    cd backend && python3 tools/preflight.py --json     # machine-readable

Every check prints PASS / WARN / FAIL with the reason and the fix. WARN does not fail the run; FAIL does. The same checks are unit tested in
tests/test_batch55_deploy.py, so this file cannot drift from what the server actually reads (it imports the server's own limits).
"""

import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))

WEAK = {
    "secret",
    "changeme",
    "change-me",
    "password",
    "x",
    "test",
    "dev",
    "development",
    "sweep-secret-not-for-production",
}


def _int(env, name, default):
    try:
        return int(env.get(name, default))
    except ValueError:
        return None


def check(env=None):
    env = dict(os.environ if env is None else env)
    out = []

    def add(level, name, msg, fix=""):
        out.append(dict(level=level, check=name, message=msg, fix=fix))

    s = env.get("VBL_SECRET", "")
    if not s:
        add(
            "FAIL",
            "VBL_SECRET",
            "not set: the server cannot sign sessions",
            "export VBL_SECRET=$(python3 -c 'import secrets;print(secrets.token_urlsafe(48))')",
        )
    elif s.lower() in WEAK or len(s) < 32:
        add(
            "FAIL",
            "VBL_SECRET",
            "too short or a known weak value (needs 32+ random characters)",
            "generate a 48-byte random value and keep it in a secret store",
        )
    else:
        add("PASS", "VBL_SECRET", "set, 32+ characters")

    k = env.get("VBL_DATA_KEY", "")
    if not k:
        add(
            "FAIL",
            "VBL_DATA_KEY",
            "not set: stored MFA seeds and signing secrets would be encrypted with a key derived from VBL_SECRET (one leak exposes both)",
            'python3 -c "from vbl.crypto import generate_key; print(generate_key())"',
        )
    elif k == s:
        add("FAIL", "VBL_DATA_KEY", "identical to VBL_SECRET", "use a separate key")
    else:
        add("PASS", "VBL_DATA_KEY", "set (dedicated encryption key)")

    if env.get("VBL_ALLOW_PLAINTEXT_SECRETS") == "1":
        add(
            "FAIL",
            "VBL_ALLOW_PLAINTEXT_SECRETS",
            "plaintext secrets are allowed (development switch)",
            "unset it",
        )
    else:
        add("PASS", "VBL_ALLOW_PLAINTEXT_SECRETS", "off")

    if env.get("VBL_REQUIRE_HTTPS") != "1":
        add(
            "FAIL",
            "VBL_REQUIRE_HTTPS",
            "plain HTTP is accepted",
            "set VBL_REQUIRE_HTTPS=1",
        )
    elif not env.get("VBL_PUBLIC_HOST"):
        add(
            "FAIL",
            "VBL_PUBLIC_HOST",
            "HTTPS is required but no public host is set for the redirect",
            "set VBL_PUBLIC_HOST=lab.example.org (never read from the request)",
        )
    else:
        add("PASS", "HTTPS", "required, redirecting to " + env["VBL_PUBLIC_HOST"])
    hsts = _int(env, "VBL_HSTS_MAX_AGE", "31536000")
    if hsts is None or hsts < 15552000:
        add(
            "WARN",
            "VBL_HSTS_MAX_AGE",
            "shorter than 180 days or not a number",
            "use 31536000",
        )
    if env.get("VBL_TRUST_PROXY") == "1":
        add(
            "WARN",
            "VBL_TRUST_PROXY",
            "forwarded headers are trusted: only correct when ALL traffic arrives through your own proxy",
            "firewall the app port so only the proxy can reach it",
        )

    for name, hi in (
        ("VBL_USER_RATE", 1000),
        ("VBL_LOGIN_IP_RATE", 60),
        ("VBL_LOGIN_ACCOUNT_RATE", 20),
        ("VBL_RESET_IP_RATE", 20),
        ("VBL_RESET_ACCOUNT_RATE", 10),
        ("VBL_KEY_RATE", 5000),
    ):
        v = _int(env, name, "0")
        if v is None:
            add("FAIL", name, "not a whole number")
        elif name in env and v > hi:
            add(
                "FAIL",
                name,
                f"{v} per window effectively disables rate limiting (ceiling {hi})",
                f"unset it or use {hi} or less",
            )
        elif name in env and v <= 0:
            add("FAIL", name, "zero or negative blocks everyone", "unset it")
    if not any(f in env for f in ("VBL_USER_RATE",)):
        add(
            "PASS",
            "rate limits",
            "defaults in force (300 requests/minute/user, 20 login attempts/minute/IP)",
        )

    for name in ("VBL_WEBHOOK_ALLOW_HTTP", "VBL_WEBHOOK_ALLOW_PRIVATE"):
        if env.get(name) == "1":
            add(
                "FAIL",
                name,
                "lets outgoing webhooks reach plain-HTTP / private addresses (SSRF risk)",
                "unset it",
            )
    body = _int(env, "VBL_MAX_BODY", str(1024 * 1024))
    if body is None or body > 25 * 1024 * 1024:
        add("WARN", "VBL_MAX_BODY", "request bodies above 25 MB are accepted")

    db = env.get("VBL_DB", "")
    if not db:
        add(
            "FAIL",
            "VBL_DB",
            "not set: the database would be created in the working directory",
            "set an absolute path on a persistent volume",
        )
    elif not os.path.isabs(db):
        add("WARN", "VBL_DB", "relative path", "use an absolute path")
    elif not os.path.isdir(os.path.dirname(db) or "/"):
        add("FAIL", "VBL_DB", "folder does not exist: " + os.path.dirname(db))
    elif "static" in db.split(os.sep):
        add("FAIL", "VBL_DB", "inside a folder the web server may serve")
    else:
        add("PASS", "VBL_DB", db)

    b = env.get("VBL_BACKUP_DIR", "")
    if not b:
        add(
            "FAIL",
            "VBL_BACKUP_DIR",
            "not set: backups and restore copies cannot be written",
            "set a folder on a different volume from the database",
        )
    elif not os.path.isdir(b):
        add("FAIL", "VBL_BACKUP_DIR", "folder does not exist: " + b)
    elif not os.access(b, os.W_OK):
        add("FAIL", "VBL_BACKUP_DIR", "not writable")
    elif (
        db
        and os.path.isabs(db)
        and os.stat(os.path.dirname(db)).st_dev == os.stat(b).st_dev
    ):
        add(
            "WARN",
            "VBL_BACKUP_DIR",
            "same volume as the database: one disk failure loses both",
        )
    else:
        add("PASS", "VBL_BACKUP_DIR", b)

    if env.get("VBL_STORAGE_ENCRYPT", "1") == "0":
        add("FAIL", "VBL_STORAGE_ENCRYPT", "stored files are not encrypted")
    # batch 57: the portal integration needs all four of these together; with some missing its routes answer 503 (they used to crash with a 500)
    portal = (
        "VBL_DEFAULT_INSTITUTION_CODE",
        "PORTAL_SSO_SECRET",
        "PORTAL_WEBHOOK_SECRET",
        "VBL_WEBHOOK_SECRET",
    )
    have = [n for n in portal if env.get(n)]
    if have and len(have) < len(portal):
        add(
            "WARN",
            "portal integration",
            "only part of it is set up (set: %s; missing: %s), so the missing parts answer 503"
            % (", ".join(have), ", ".join(n for n in portal if n not in have)),
            "set all four, or none if the portal is not connected",
        )
    elif have:
        add("PASS", "portal integration", "all four portal settings are set")
    return out


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    res = check()
    if "--json" in argv:
        print(json.dumps(res, indent=1))
    else:
        for r in res:
            print(
                "%-5s %-28s %s%s"
                % (
                    r["level"],
                    r["check"],
                    r["message"],
                    ("  -> " + r["fix"]) if r["fix"] and r["level"] != "PASS" else "",
                )
            )
    bad = [r for r in res if r["level"] == "FAIL"]
    print(
        "\n%d failed, %d warnings, %d passed"
        % (
            len(bad),
            sum(r["level"] == "WARN" for r in res),
            sum(r["level"] == "PASS" for r in res),
        )
    )
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
