"""SEC006 Institutional Data Classification, SEC007 Sensitive Data Detection.

``SensitiveScanner`` finds personal and confidential data in free text with validated patterns (Luhn for cards, structure for identifiers, context words for numbers that are otherwise
ambiguous) and returns *where* and *what kind* without keeping the value.  ``ClassificationService`` assigns a classification level to tables, columns, record kinds and document types
(built-in defaults, overridable per tenant) and can sample live tables to find content that is more sensitive than its label says.

The detectors are rules, not a model: they have measured precision on the patterns below and will miss free-form personal facts ("my neighbour Wanjiru in Kisumu").
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..core.db import now
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from .common import LEVELS, max_level, rank, stable_hash

ID_CONTEXT = re.compile(r"(?i)\b(?:national\s*id|id\s*(?:no|number|card)|identity\s*(?:card|number)|huduma)\b")
MPESA_CONTEXT = re.compile(r"(?i)m-?pesa|transaction|confirmed|paybill|till")
DOB_CONTEXT = re.compile(r"(?i)\b(?:born|dob|date\s+of\s+birth|birthday)\b")
PASSPORT_CONTEXT = re.compile(r"(?i)\bpassport\b")

# kind -> (pattern, level, category, label)
PATTERNS: dict[str, tuple[re.Pattern, str, str, str]] = {
    "email": (re.compile(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b"), "confidential", "contact", "EMAIL"),
    "phone": (re.compile(r"(?<![\w.])(?:\+?254[\s-]?|0)[17]\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)"), "confidential", "contact", "PHONE"),
    "kra_pin": (re.compile(r"\b[AP]\d{9}[A-Z]\b"), "restricted", "tax", "KRA_PIN"),
    "private_key": (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "restricted", "credential", "PRIVATE_KEY"),
    "jwt": (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"), "restricted", "credential", "TOKEN"),
    "api_key": (re.compile(r"\b(?:sk-[A-Za-z0-9_\-]{16,}|hf_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_\-]{30,}|ghp_[A-Za-z0-9]{30,})\b"), "restricted", "credential", "API_KEY"),
    "password": (re.compile(r"(?i)\b(?:password|passwd|pwd|passcode|pin)\s*(?:is|=|:)\s*\S{3,}"), "restricted", "credential", "PASSWORD"),
    "iban": (re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b"), "restricted", "financial", "IBAN"),
}
CARD_RX = re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)")
ID_RX = re.compile(r"(?<!\d)\d{7,8}(?!\d)")
MPESA_RX = re.compile(r"\b(?=[A-Z0-9]{10}\b)(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10}\b")
DOB_RX = re.compile(r"\b(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b")
PASSPORT_RX = re.compile(r"\b[A-Z]\d{7,8}\b")
ADMISSION_DEFAULT = r"\b[A-Z]{2,5}/\d{3,5}/\d{2,4}\b"

# Kenya Data Protection Act 2019 "sensitive personal data" categories - keyword evidence only, always low confidence
SPECIAL_CATEGORIES: dict[str, tuple[str, ...]] = {
    "health": ("hiv", "aids", "tuberculosis", "pregnant", "pregnancy", "diagnosed", "diagnosis", "medication", "prescription", "disability", "disabled", "depression", "anxiety", "mental health", "epilep", "cancer", "diabet"),
    "religion_belief": ("muslim", "christian", "hindu", "atheist", "church member", "religion"),
    "ethnicity_race": ("ethnic", "tribe", "tribal", "race", "racial"),
    "sexual_orientation": ("gay", "lesbian", "bisexual", "transgender", "sexual orientation"),
    "family_marital": ("divorced", "widowed", "single mother", "single parent", "next of kin", "marital status"),
    "biometric_genetic": ("fingerprint", "biometric", "dna", "genetic", "face id", "iris"),
    "criminal": ("convicted", "arrested", "criminal record", "charged with", "imprisoned"),
}
CATEGORY_RX = {k: re.compile(r"(?i)\b(?:" + "|".join(re.escape(w) for w in ws) + r")") for k, ws in SPECIAL_CATEGORIES.items()}


@dataclass
class Detection:
    kind: str
    start: int
    end: int
    level: str
    category: str
    label: str
    confidence: float = 0.9

    def to_dict(self, text: str | None = None) -> dict:
        d = {"kind": self.kind, "start": self.start, "end": self.end, "level": self.level, "category": self.category, "confidence": self.confidence}
        if text is not None:
            d["masked"] = mask_value(text[self.start:self.end], self.kind)
        return d


def luhn_ok(digits: str) -> bool:
    nums = [int(c) for c in digits][::-1]
    total = sum(n if i % 2 == 0 else (n * 2 - 9 if n * 2 > 9 else n * 2) for i, n in enumerate(nums))
    return len(nums) >= 13 and total % 10 == 0


def mask_value(value: str, kind: str) -> str:
    if kind == "email" and "@" in value:
        user, _, host = value.partition("@")
        return user[:1] + "***@" + host
    if len(value) <= 4:
        return "*" * len(value)
    keep = 2 if kind in ("password", "api_key", "jwt", "private_key") else 3
    return value[:keep] + "*" * (len(value) - keep - 2) + value[-2:] if kind not in ("password", "api_key", "jwt", "private_key") else value[:keep] + "***"


class SensitiveScanner:
    """Finds sensitive data in text.  ``admission_pattern`` is the college's student-number format (config ``sec.admission_number_pattern``)."""

    def __init__(self, admission_pattern: str = ADMISSION_DEFAULT, salt: str = "silas"):
        try:
            self.admission = re.compile(admission_pattern)
        except re.error as exc:
            raise ValidationError(f"admission number pattern is not a valid regular expression: {exc}") from exc
        self.salt = salt

    def scan(self, text: str, *, special: bool = True) -> list[Detection]:
        text = text or ""
        found: list[Detection] = []
        for kind, (rx, level, cat, label) in PATTERNS.items():
            found += [Detection(kind, m.start(), m.end(), level, cat, label) for m in rx.finditer(text)]
        for m in CARD_RX.finditer(text):
            digits = re.sub(r"\D", "", m.group())
            if luhn_ok(digits):
                found.append(Detection("card", m.start(), m.end(), "restricted", "financial", "CARD", 0.97))
        for m in ID_RX.finditer(text):
            window = text[max(0, m.start() - 40):m.start()]
            if ID_CONTEXT.search(window):
                found.append(Detection("national_id", m.start(), m.end(), "restricted", "identity", "NATIONAL_ID", 0.9))
        for m in MPESA_RX.finditer(text):
            if MPESA_CONTEXT.search(text[max(0, m.start() - 50):m.end() + 50]):
                found.append(Detection("mpesa_code", m.start(), m.end(), "confidential", "financial", "MPESA_CODE", 0.8))
        for m in DOB_RX.finditer(text):
            if DOB_CONTEXT.search(text[max(0, m.start() - 30):m.start()]):
                found.append(Detection("date_of_birth", m.start(), m.end(), "confidential", "identity", "DOB", 0.85))
        for m in PASSPORT_RX.finditer(text):
            if PASSPORT_CONTEXT.search(text[max(0, m.start() - 30):m.start()]):
                found.append(Detection("passport", m.start(), m.end(), "restricted", "identity", "PASSPORT", 0.85))
        for m in self.admission.finditer(text):
            found.append(Detection("student_number", m.start(), m.end(), "confidential", "identity", "STUDENT_NO", 0.85))
        if special:
            for cat, rx in CATEGORY_RX.items():
                for m in rx.finditer(text):
                    found.append(Detection("special_category", m.start(), m.end(), "restricted", cat, "SENSITIVE_TOPIC", 0.5))
        return self._resolve(found)

    @staticmethod
    def _resolve(found: list[Detection]) -> list[Detection]:
        """Overlaps are resolved in favour of the higher level, then the longer span."""
        found.sort(key=lambda d: (d.start, -(d.end - d.start)))
        out: list[Detection] = []
        for d in sorted(found, key=lambda d: (-rank(d.level), -(d.end - d.start), -d.confidence, d.start)):
            if not any(d.start < o.end and o.start < d.end for o in out):
                out.append(d)
        return sorted(out, key=lambda d: d.start)

    def summarise(self, text: str) -> dict:
        ds = self.scan(text)
        kinds: dict[str, int] = {}
        for d in ds:
            kinds[d.kind] = kinds.get(d.kind, 0) + 1
        specials = sorted({d.category for d in ds if d.kind == "special_category"})
        return {"count": len(ds), "kinds": kinds, "level": max_level(*(d.level for d in ds)) if ds else "public", "special_categories": specials,
                "has_credentials": any(d.category == "credential" for d in ds)}

    def redact(self, text: str, mode: str = "label", *, skip_kinds: tuple = ("special_category",)) -> tuple[str, list[dict]]:
        """mode: label -> [EMAIL]; mask -> j***@x.org; hash -> [EMAIL:3fa9c1d2] (stable, so repeated mentions stay linkable without the value)."""
        if mode not in ("label", "mask", "hash"):
            raise ValidationError("mode must be label, mask or hash")
        out, last, report = [], 0, []
        for d in self.scan(text):
            if d.kind in skip_kinds:
                continue
            raw = text[d.start:d.end]
            out.append(text[last:d.start])
            out.append({"label": f"[{d.label}]", "mask": mask_value(raw, d.kind), "hash": f"[{d.label}:{stable_hash(raw, self.salt)}]"}[mode])
            last = d.end
            report.append({"kind": d.kind, "level": d.level})
        out.append(text[last:])
        return "".join(out), report


# --------------------------------------------------------------------------- classification
DEFAULT_TABLE_LEVELS = {
    "users": ("confidential", ["identity", "contact"]), "audit_log": ("restricted", ["accountability"]), "provider_keys": ("restricted", ["credential"]), "sec_secrets": ("restricted", ["credential"]),
    "sec_credentials": ("restricted", ["credential"]), "sec_prompt_log": ("restricted", ["conversation"]), "messages": ("confidential", ["conversation"]), "conversations": ("confidential", ["conversation"]),
    "memory_items": ("confidential", ["profile"]), "ins_requests": ("confidential", ["student_support"]), "ins_questions": ("internal", ["questions"]), "ins_cases": ("confidential", ["workflow"]),
    "edu_attempts": ("confidential", ["academic"]), "edu_mastery": ("confidential", ["academic"]), "edu_feedback": ("confidential", ["academic"]), "intg_profiles": ("confidential", ["identity", "academic"]),
    "intg_notifications": ("confidential", ["contact"]), "intg_records_cache": ("restricted", ["fees", "library", "registration"]), "documents": ("internal", ["knowledge"]), "chunks": ("internal", ["knowledge"]),
    "ins_records": ("internal", ["institutional"]), "ins_announcements": ("internal", ["notice"]), "ins_faq": ("public", ["faq"]), "tenants": ("internal", ["configuration"]), "config_versions": ("internal", ["configuration"]),
}
DEFAULT_KIND_LEVELS = {"office": "public", "calendar_event": "public", "programme": "public", "course": "public", "fee_item": "public", "fee_policy": "public", "grading_scale": "public", "exam_slot": "internal", "playbook": "internal"}
DEFAULT_DOC_LEVELS = {"policy": "internal", "handbook": "public", "syllabus": "public", "fees": "public", "form": "public", "timetable": "internal", "minutes": "confidential", "hr": "restricted", "contract": "confidential"}
SUBJECT_TYPES = ("table", "column", "record_kind", "doc_type")
PII_COLUMN_HINTS = re.compile(r"(?i)(email|phone|msisdn|national|passport|dob|birth|address|password|secret|token|ciphertext|api_?key|kra|salary|medical|disab)")


class ClassificationService:
    def __init__(self, app, scanner: SensitiveScanner):
        self.app, self.db, self.scanner = app, app.db, scanner

    def set(self, tenant_id: str, subject_type: str, subject: str, level: str, *, categories: list[str] | None = None, note: str = "", actor: str | None = None) -> dict:
        if subject_type not in SUBJECT_TYPES:
            raise ValidationError(f"subject_type must be one of {list(SUBJECT_TYPES)}")
        if level not in LEVELS:
            raise ValidationError(f"level must be one of {list(LEVELS)}")
        if not subject or len(subject) > 120:
            raise ValidationError("subject is required")
        row = self.db.one("SELECT id FROM sec_classification WHERE tenant_id=? AND subject_type=? AND subject=?", [tenant_id, subject_type, subject])
        data = {"level": level, "categories": jdumps(categories or []), "note": note[:300]}
        if row:
            self.db.update("sec_classification", data, "id=?", [row["id"]])
        else:
            self.db.insert("sec_classification", {"id": new_id("scl"), "tenant_id": tenant_id, "subject_type": subject_type, "subject": subject, "created_by": actor, "created_at": now(), **data})
        self.app.audit.record("sec.classification.set", actor=actor, tenant_id=tenant_id, target=f"{subject_type}:{subject}", detail={"level": level})
        return self.get(tenant_id, subject_type, subject)

    def get(self, tenant_id: str, subject_type: str, subject: str) -> dict:
        row = self.db.one("SELECT * FROM sec_classification WHERE tenant_id=? AND subject_type=? AND subject=?", [tenant_id, subject_type, subject])
        if row:
            return {"subject_type": subject_type, "subject": subject, "level": row["level"], "categories": jloads(row["categories"], []), "source": "tenant", "note": row["note"]}
        if subject_type == "table" and subject in DEFAULT_TABLE_LEVELS:
            lvl, cats = DEFAULT_TABLE_LEVELS[subject]
            return {"subject_type": subject_type, "subject": subject, "level": lvl, "categories": cats, "source": "default"}
        if subject_type == "record_kind" and subject in DEFAULT_KIND_LEVELS:
            return {"subject_type": subject_type, "subject": subject, "level": DEFAULT_KIND_LEVELS[subject], "categories": [], "source": "default"}
        if subject_type == "doc_type" and subject in DEFAULT_DOC_LEVELS:
            return {"subject_type": subject_type, "subject": subject, "level": DEFAULT_DOC_LEVELS[subject], "categories": [], "source": "default"}
        if subject_type == "column" and PII_COLUMN_HINTS.search(subject.rsplit(".", 1)[-1]):
            return {"subject_type": subject_type, "subject": subject, "level": "confidential", "categories": ["personal"], "source": "name_heuristic"}
        return {"subject_type": subject_type, "subject": subject, "level": "internal", "categories": [], "source": "fallback"}

    def remove(self, tenant_id: str, subject_type: str, subject: str, actor: str | None = None) -> dict:
        n = self.db.execute("DELETE FROM sec_classification WHERE tenant_id=? AND subject_type=? AND subject=?", [tenant_id, subject_type, subject])
        if not n:
            raise NotFound("no tenant override for that subject")
        self.app.audit.record("sec.classification.remove", actor=actor, tenant_id=tenant_id, target=f"{subject_type}:{subject}")
        return {"removed": True, "now": self.get(tenant_id, subject_type, subject)}

    def catalogue(self, tenant_id: str) -> dict:
        tables = []
        for t in sorted(self.db.tables()):
            if t.startswith(("schema_", "sqlite_")):
                continue
            c = self.get(tenant_id, "table", t)
            cols = [r["name"] for r in self.db.query(f"PRAGMA table_info({t})")] if self.db.dialect == "sqlite" else []
            pii_cols = [x for x in cols if PII_COLUMN_HINTS.search(x)]
            tables.append({"table": t, "level": c["level"], "categories": c["categories"], "source": c["source"], "personal_columns": pii_cols, "tenant_scoped": "tenant_id" in cols})
        by_level = {l: sum(t["level"] == l for t in tables) for l in LEVELS}
        return {"tables": tables, "by_level": by_level, "unclassified_with_personal_columns": [t["table"] for t in tables if t["source"] in ("fallback",) and t["personal_columns"]]}

    def classify_text(self, text: str, *, floor: str = "public") -> dict:
        s = self.scanner.summarise(text)
        return {**s, "level": max_level(s["level"], floor)}

    def audit_tables(self, tenant_id: str, *, sample: int = 40, tables: list[str] | None = None) -> dict:
        """Samples rows of each tenant-scoped table and reports those whose content is more sensitive than their classification."""
        findings, checked = [], 0
        names = tables or [t for t in self.db.tables() if not t.startswith(("schema_", "sqlite_", "sec_", "audit_"))]
        for t in names:
            if self.db.dialect != "sqlite":
                break
            cols = [r["name"] for r in self.db.query(f"PRAGMA table_info({t})") if r["type"].upper().startswith(("TEXT", "VARCHAR"))]
            if not cols:
                continue
            where, params = ("WHERE tenant_id=? ", [tenant_id]) if "tenant_id" in [r["name"] for r in self.db.query(f"PRAGMA table_info({t})")] else ("", [])
            rows = self.db.query(f"SELECT {','.join(cols)} FROM {t} {where}LIMIT ?", params + [sample])
            checked += 1
            kinds: dict[str, int] = {}
            top = "public"
            for r in rows:
                for v in r.values():
                    if isinstance(v, str) and len(v) > 5:
                        for d in self.scanner.scan(v, special=False):
                            kinds[d.kind] = kinds.get(d.kind, 0) + 1
                            top = max_level(top, d.level)
            declared = self.get(tenant_id, "table", t)["level"]
            if kinds and rank(top) > rank(declared):
                findings.append({"table": t, "declared": declared, "content_suggests": top, "kinds": kinds, "action": f"classify {t} as {top} or stop storing these values"})
        return {"tables_sampled": checked, "sample_rows": sample, "findings": findings, "clean": not findings}

    def record_detections(self, tenant_id: str, source: str, source_id: str | None, text: str) -> dict:
        s = self.scanner.summarise(text)
        for kind, n in s["kinds"].items():
            self.db.insert("sec_detections", {"tenant_id": tenant_id, "source": source, "source_id": source_id, "kind": kind, "count": n, "level": s["level"], "created_at": now()})
        return s

    def detection_stats(self, tenant_id: str, days: int = 30) -> dict:
        rows = self.db.query("SELECT source, kind, SUM(count) n FROM sec_detections WHERE tenant_id=? AND created_at>=? GROUP BY source, kind ORDER BY n DESC", [tenant_id, now() - days * 86400])
        return {"days": days, "by_source_kind": rows, "total": sum(r["n"] for r in rows)}
