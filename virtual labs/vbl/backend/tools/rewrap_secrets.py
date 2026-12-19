#!/usr/bin/env python3
"""Encrypts every plaintext secret in the database (MFA seeds, integration credentials, webhook secrets) and re-encrypts sealed ones under the
current primary key. Run after upgrading to batch 27, and after rotating VBL_DATA_KEY (put the NEW key first in VBL_DATA_KEY, keep the old one
second until this has run, then drop it).
    VBL_DATA_KEY=... VBL_SECRET=... VBL_DB=vbl.db python3 tools/rewrap_secrets.py [--check]
--check only reports counts and exits 1 if any plaintext secret remains."""

import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from vbl import crypto
from vbl.db import Database

if __name__ == "__main__":
    db = Database(os.environ.get("VBL_DB", "vbl.db"))
    if "--check" in sys.argv:
        inv = crypto.inventory(db)
        print(inv, "key:", crypto.key_source())
        sys.exit(1 if any(v["plaintext"] for v in inv.values()) else 0)
    print("rewrapped:", crypto.rewrap(db), "key:", crypto.key_source())
