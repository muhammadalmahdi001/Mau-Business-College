"""SEC008 Personal Data Protection.

Four controls that sit between stored personal data and anything that leaves its home:

* ``pseudonymise`` / ``restore`` - replace identifiers with numbered placeholders before text goes to a model, then put the originals back into the reply for the person entitled to see them;
* ``prepare_for_destination`` - decides, from the destination's clearance level, whether text may go as it is, must be pseudonymised, or must not go at all (credentials never leave);
* ``minimise`` - keeps only the fields a stated purpose needs;
* ``mask_row`` - hides personal columns from roles that are not cleared for them.
"""
from __future__ import annotations

import re

from ..core.security import Principal
from ..errors import Forbidden, ValidationError
from .common import rank
from .detect import PII_COLUMN_HINTS, SensitiveScanner, mask_value

PURPOSE_FIELDS = {
    "support_ticket": {"id", "subject", "body", "category", "priority", "status", "created_at"},
    "timetable": {"course_code", "day", "start_min", "end_min", "venue", "class_group"},
    "notification": {"user_id", "channel", "subject", "body"},
    "usage_report": {"module", "count", "role", "date"},
    "analytics": {"programme", "term", "mark", "grade", "unit_code"},
}
CLEARED_ROLES = {"confidential": {"staff", "registrar", "admin"}, "restricted": {"registrar", "admin"}}


class PersonalDataProtection:
    def __init__(self, app, scanner: SensitiveScanner):
        self.app, self.scanner = app, scanner

    def pseudonymise(self, text: str, *, keep_kinds: tuple = ("special_category",)) -> tuple[str, dict]:
        """Returns (text with <EMAIL_1> style placeholders, mapping placeholder -> original).  The same value always receives the same placeholder within one call."""
        seen: dict[tuple[str, str], str] = {}
        counters: dict[str, int] = {}
        mapping: dict[str, str] = {}
        out, last = [], 0
        for d in self.scanner.scan(text):
            if d.kind in keep_kinds:
                continue
            raw = text[d.start:d.end]
            key = (d.label, raw)
            if key not in seen:
                counters[d.label] = counters.get(d.label, 0) + 1
                seen[key] = f"<{d.label}_{counters[d.label]}>"
                mapping[seen[key]] = raw
            out.append(text[last:d.start])
            out.append(seen[key])
            last = d.end
        out.append(text[last:])
        return "".join(out), mapping

    @staticmethod
    def restore(text: str, mapping: dict) -> str:
        for token in sorted(mapping, key=len, reverse=True):
            text = text.replace(token, mapping[token])
        return text

    def prepare_for_destination(self, text: str, *, ceiling: str, allow_credentials: bool = False) -> dict:
        """ceiling is the highest classification the destination may receive.  Returns the decision and the text to send (None when blocked)."""
        s = self.scanner.summarise(text)
        if s["has_credentials"] and not allow_credentials:
            clean, _ = self.scanner.redact(text, "label", skip_kinds=("special_category",))
            return {"decision": "redacted", "reason": "credentials are never sent to a model", "text": clean, "summary": s, "mapping": {}}
        if rank(s["level"]) <= rank(ceiling):
            return {"decision": "allow", "reason": f"content is {s['level']}, destination is cleared for {ceiling}", "text": text, "summary": s, "mapping": {}}
        if ceiling == "public" and s["special_categories"]:
            return {"decision": "block", "reason": "special-category personal data cannot go to a destination cleared only for public data", "text": None, "summary": s, "mapping": {}}
        clean, mapping = self.pseudonymise(text)
        return {"decision": "pseudonymised", "reason": f"content is {s['level']} but destination is cleared for {ceiling}", "text": clean, "summary": s, "mapping": mapping}

    @staticmethod
    def minimise(record: dict, purpose: str, extra_allowed: set | None = None) -> dict:
        if purpose not in PURPOSE_FIELDS:
            raise ValidationError(f"unknown purpose '{purpose}'", detail={"purposes": sorted(PURPOSE_FIELDS)})
        allowed = PURPOSE_FIELDS[purpose] | (extra_allowed or set())
        return {"data": {k: v for k, v in record.items() if k in allowed}, "dropped": sorted(set(record) - allowed)}

    def can_see(self, p: Principal, level: str) -> bool:
        return level in ("public", "internal") or p.role in CLEARED_ROLES.get(level, set())

    def mask_row(self, p: Principal, row: dict, *, level: str = "confidential", owner_key: str | None = "user_id") -> dict:
        """Personal columns are shown to the owner of the row and to roles cleared for ``level``; everyone else sees masked values."""
        if self.can_see(p, level) or (owner_key and row.get(owner_key) == p.user_id):
            return dict(row)
        out = {}
        for k, v in row.items():
            if isinstance(v, str) and PII_COLUMN_HINTS.search(k):
                out[k] = mask_value(v, "email" if "email" in k.lower() else k)
            elif isinstance(v, str) and v:
                out[k] = self.scanner.redact(v, "mask")[0]
            else:
                out[k] = v
        return out

    def require_clearance(self, p: Principal, level: str) -> None:
        if not self.can_see(p, level):
            raise Forbidden(f"role '{p.role}' is not cleared for {level} data")

    def data_map(self, tenant_id: str) -> dict:
        """Where personal data of a person is held: every table with a user column, its classification and whether it is covered by the privacy hub."""
        covered = set()
        for pr in self.app.privacy.providers.values() if getattr(self.app, "privacy", None) else []:
            try:
                covered |= {ds.table for ds in pr.datasets(Principal(user_id="x", tenant_id=tenant_id))}
            except Exception:  # noqa: BLE001 - a provider that cannot enumerate is reported as uncovered
                pass
        out = []
        for t in sorted(self.app.db.tables()):
            if self.app.db.dialect != "sqlite" or t.startswith(("schema_", "sqlite_")):
                continue
            cols = [r["name"] for r in self.app.db.query(f"PRAGMA table_info({t})")]
            ucols = [c for c in cols if c in ("user_id", "owner_id", "requester_id", "subject_user_id", "created_by")]
            if ucols:
                out.append({"table": t, "user_columns": ucols, "level": self.app.sec.classification.get(tenant_id, "table", t)["level"], "in_privacy_hub": t in covered})
        return {"tables": out, "personal_tables": len(out), "not_in_privacy_hub": [x["table"] for x in out if not x["in_privacy_hub"] and x["level"] in ("confidential", "restricted")]}
