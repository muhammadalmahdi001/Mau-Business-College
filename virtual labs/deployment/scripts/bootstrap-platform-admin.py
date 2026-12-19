#!/usr/bin/env python3
"""Create the FIRST platform administrator in a fresh production VBL database, using VBL's own service
(vbl.services.platform.bootstrap_platform_admin). Nothing is reimplemented here.
    cd vbl/backend && VBL_SECRET=... VBL_DATA_KEY=... VBL_DB=../../data/vbl/vbl.db \
      python3 ../../deployment/scripts/bootstrap-platform-admin.py you@example.org "Your Name"
The password is read from the prompt (or MAU_BOOTSTRAP_PASSWORD) and never written to disk or logs."""
import getpass, os, sys
sys.path.insert(0, os.getcwd())
from vbl.container import VBL
if len(sys.argv) != 3:
    sys.exit(__doc__)
email, name = sys.argv[1], sys.argv[2]
pw = os.environ.get("MAU_BOOTSTRAP_PASSWORD") or getpass.getpass("Password (12+ chars): ")
v = VBL(os.environ.get("VBL_DB", "vbl.db"))
actor = v.platform.bootstrap_platform_admin(email, name, pw)
print("platform administrator created:", email)
