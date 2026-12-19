"""Batch 48: find service methods that nothing calls. A public method on a container service that no route, no other service and no tool
refers to is built but unreachable. Run from backend/:  python3 tools/orphan_audit.py   (exit 1 if any are found)

A name used anywhere else counts as a caller, so this is a floor, not a ceiling: methods reached only through a generic dispatch can look
used when they are not wired to a route of their own."""

import glob
import inspect
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
os.environ.setdefault("VBL_SECRET", "x")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
from vbl.container import VBL  # noqa: E402


# Methods that are deliberately not reachable over HTTP, or whose job is done by a newer route. Every entry needs its reason; a new orphan that is not
# listed here fails the audit.
ALLOWED = {
    (
        "enterprise",
        "award_rfq",
    ): "superseded: POST /purchasing/rfqs/{rfq_id}/award (batch 41) awards and creates the purchase order",
    (
        "registers",
        "complete_placement",
    ): "superseded: POST /attachments/placements/{placement_id}/complete (batch 45)",
    (
        "secctl",
        "has_consent",
    ): "kept for services that need a positive opt-in; the opt-out check used so far is SecurityControlsService.withdrawn / consent_withdrawn",
    (
        "secctl",
        "register_scanner",
    ): "takes a Python callable (a malware scanner plug-in), so it is set up in code, never over HTTP",
    ("settings", "get_config"): "internal helper for services reading a setting",
    (
        "integration",
        "portal_confirmation_for",
    ): "internal reverse lookup used by the portal webhook path in code",
}


def orphans():
    v = VBL()
    files = glob.glob("vbl/**/*.py", recursive=True) + [
        f
        for f in glob.glob("tools/*.py")
        if os.path.basename(f) not in ("wiring_audit.py", "orphan_audit.py")
    ]  # audit tools only list names
    src = "\n".join(open(f).read() for f in files)
    out = {}
    for name, obj in vars(v).items():
        if obj.__class__.__module__.startswith("vbl.db") or not hasattr(
            obj, "__class__"
        ):
            continue
        for m, _ in inspect.getmembers(obj, inspect.ismethod):
            if m.startswith("_"):
                continue
            uses = len(re.findall(r"\b%s\b" % re.escape(m), src)) - len(
                re.findall(r"def %s\b" % re.escape(m), src)
            )
            if uses == 0:
                out.setdefault(name, []).append(m)
    return {
        k: [m for m in ms if (k, m) not in ALLOWED]
        for k, ms in out.items()
        if [m for m in ms if (k, m) not in ALLOWED]
    }


if __name__ == "__main__":
    o = orphans()
    for k, ms in sorted(o.items()):
        print(k, ms)
    print("orphans:", sum(len(m) for m in o.values()))
    sys.exit(1 if o else 0)
