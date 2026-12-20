"""INTG022 API Version Management.

The portal and SILAS evolve separately.  A version registry says which API versions SILAS speaks, which are deprecated and when they stop; clients choose with the ``Silas-API-Version`` header (or
``Accept: application/vnd.silas.v2+json``); older payload shapes are *adapted* to the current one at the edge so the rest of the code sees one shape; deprecated versions get ``Deprecation``,
``Sunset`` and ``Link`` headers; and usage is counted per client so retirement is a decision made with facts.
"""
from __future__ import annotations

import re
import time

from ..core.db import now
from ..errors import ValidationError

VERSIONS = {
    "v1": {"status": "deprecated", "released": "2026-01-15", "sunset": "2027-06-30", "notes": "Flat user payloads (userid, fullname, type) and day names in timetable entries."},
    "v2": {"status": "current", "released": "2026-09-01", "sunset": None, "notes": "Canonical payloads: id, name, role; numeric weekday; ISO dates."},
}
CURRENT = "v2"
ROLE_ALIASES_V1 = {"type": "role", "userid": "id", "fullname": "name", "mail": "email"}
DAYS = {"mon": 0, "monday": 0, "tue": 1, "tuesday": 1, "wed": 2, "wednesday": 2, "thu": 3, "thursday": 3, "fri": 4, "friday": 4, "sat": 5, "saturday": 5, "sun": 6, "sunday": 6}


def sunset_ts(v: str) -> float | None:
    s = VERSIONS[v]["sunset"]
    return time.mktime(time.strptime(s, "%Y-%m-%d")) if s else None


class VersionManager:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def registry(self) -> dict:
        t = now()
        return {"current": CURRENT, "versions": [{"version": k, **v, "days_to_sunset": round((sunset_ts(k) - t) / 86400) if v["sunset"] else None} for k, v in VERSIONS.items()]}

    def negotiate(self, headers: dict) -> str:
        h = {k.lower(): v for k, v in headers.items()}
        v = h.get("silas-api-version")
        if not v:
            m = re.search(r"application/vnd\.silas\.(v\d+)\+json", h.get("accept", ""))
            v = m.group(1) if m else CURRENT
        v = v.strip().lower()
        if v not in VERSIONS:
            raise ValidationError(f"API version '{v}' is not supported", detail={"supported": list(VERSIONS), "current": CURRENT})
        if VERSIONS[v]["sunset"] and sunset_ts(v) < now():
            raise ValidationError(f"API version '{v}' was retired on {VERSIONS[v]['sunset']}", detail={"supported": [k for k in VERSIONS if not VERSIONS[k]['sunset'] or sunset_ts(k) >= now()]})
        return v

    def response_headers(self, version: str) -> dict:
        h = {"Silas-API-Version": version}
        if VERSIONS[version]["status"] == "deprecated":
            h.update({"Deprecation": "true", "Sunset": time.strftime("%a, %d %b %Y 00:00:00 GMT", time.strptime(VERSIONS[version]["sunset"], "%Y-%m-%d")), "Link": f'</api/v1/intg/versions>; rel="deprecation"'})
        return h

    def adapt(self, version: str, kind: str, payload: dict) -> dict:
        """Returns the payload in the current (v2) shape."""
        if version == CURRENT or not isinstance(payload, dict):
            return payload
        p = dict(payload)
        for old, new in ROLE_ALIASES_V1.items():
            if old in p and new not in p:
                p[new] = p.pop(old)
        if kind in ("timetable", "timetable_entry") and isinstance(p.get("day"), str):
            d = DAYS.get(p["day"].strip().lower())
            if d is None:
                raise ValidationError(f"'{p['day']}' is not a day of the week")
            p["day"] = d
        if kind in ("user", "student", "trainer", "staff") and isinstance(p.get("role"), str):
            p["role"] = {"learner": "student", "lecturer": "trainer", "instructor": "trainer"}.get(p["role"].lower(), p["role"].lower())
        return p

    def track(self, tenant_id: str, version: str, client: str | None, endpoint: str) -> None:
        self.db.insert("intg_api_usage", {"tenant_id": tenant_id, "version": version, "client": (client or "unknown")[:80], "endpoint": endpoint[:120], "created_at": now()})

    def usage(self, tenant_id: str, days: int = 30) -> dict:
        since = now() - days * 86400
        rows = self.db.query("SELECT version, client, COUNT(*) n, MAX(created_at) last_seen FROM intg_api_usage WHERE tenant_id=? AND created_at>=? GROUP BY version, client ORDER BY n DESC", [tenant_id, since])
        dep = [r for r in rows if VERSIONS.get(r["version"], {}).get("status") == "deprecated"]
        return {"days": days, "by_client": rows, "still_on_deprecated": dep, "ready_to_retire": {v: not any(r["version"] == v for r in rows) for v, info in VERSIONS.items() if info["status"] == "deprecated"}}
