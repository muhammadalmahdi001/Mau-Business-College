#!/usr/bin/env python3
"""First-run setup for the MAU Virtual Labs backend on Render. Safe to run on every start (idempotent).

Uses VBL's own services (nothing is reimplemented):
  1. creates the first platform administrator if none exists  (vbl.services.platform.bootstrap_platform_admin)
  2. creates the institution that portal-signed-in learners join if it does not exist (create_institution)

Run from vbl/backend with VBL_SECRET, VBL_DATA_KEY and VBL_DB set. The password comes only from the environment
(MAU_BOOTSTRAP_PASSWORD) and is never printed or written to disk. Without MAU_BOOTSTRAP_EMAIL/PASSWORD, step 1 is
skipped when no administrator exists (so a deployment can start, and the administrator be created later by hand)."""
import os
import sys

sys.path.insert(0, os.getcwd())
from vbl.container import VBL  # noqa: E402
from vbl.security import Actor  # noqa: E402

db_path = os.environ.get("VBL_DB", "vbl.db")
os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
v = VBL(db_path)

admin = v.db.one("SELECT id FROM users WHERE role='platform_admin'")
if admin:
    actor = Actor(admin["id"], None, "platform_admin")
    print("bootstrap: platform administrator already present")
else:
    email = (os.environ.get("MAU_BOOTSTRAP_EMAIL") or "").strip()
    password = os.environ.get("MAU_BOOTSTRAP_PASSWORD") or ""
    if not email or not password:
        print("bootstrap: no platform administrator and MAU_BOOTSTRAP_EMAIL / MAU_BOOTSTRAP_PASSWORD are not set; skipping")
        sys.exit(0)
    name = os.environ.get("MAU_BOOTSTRAP_NAME", "MAU Platform Administrator")
    actor = v.platform.bootstrap_platform_admin(email, name, password)
    print("bootstrap: platform administrator created:", email)

code = (os.environ.get("VBL_DEFAULT_INSTITUTION_CODE") or "").strip()
if code:
    if v.db.one("SELECT id FROM institutions WHERE code=?", (code,)):
        print("bootstrap: institution", code, "already present")
    else:
        v.platform.create_institution(actor, code, os.environ.get("MAU_BOOTSTRAP_INSTITUTION_NAME", "MAU Business College"))
        print("bootstrap: institution created:", code)
else:
    print("bootstrap: VBL_DEFAULT_INSTITUTION_CODE is not set; portal sign-in will answer 503 until it is")
