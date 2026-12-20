"""DOC008 Document Information Extraction.

Schema-driven extraction of fields from documents.  A template is a list of fields (name, type, label synonyms, optional regex).  Deterministic passes run first:
``Label: value`` lines, a label followed by a value of the right type, then the nth value of that type in the document.  Values are validated and normalised (dates to ISO,
money to number + currency, phones to +254 form).  Fields still missing can optionally be asked of the model, whose answer is accepted only if the supporting quotation is
found verbatim in the document.  Table-shaped templates (line items) are read from the document's tables using header synonyms.  Built-in templates cover invoices, receipts,
fee structures, CVs, contracts, memos, purchase orders and timetables; tenants can add their own.
"""
from __future__ import annotations
import csv
import io
import re

from ..ai.textkit import PATTERNS, find_quote, parse_date, parse_money
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from .common import DocLLM
from .tables import parse_number, tables_from_text

TYPES = ("string", "date", "money", "number", "email", "phone", "percent", "id", "list")


def F(name, type_="string", labels=None, required=False, pattern=None, nth=0, **kw):
    return {"name": name, "type": type_, "labels": labels or [name.replace("_", " ")], "required": required, "pattern": pattern, "nth": nth, **kw}


BUILTIN = {
    "invoice": {"fields": [F("invoice_number", "id", ["invoice no", "invoice number", "invoice #", "inv no"], True, r"[A-Z0-9][A-Z0-9\-/]{2,20}"), F("invoice_date", "date", ["invoice date", "date issued", "date"], True),
                           F("due_date", "date", ["due date", "payment due", "pay by"]), F("supplier", "string", ["supplier", "from", "vendor", "billed by"]), F("customer", "string", ["bill to", "customer", "billed to", "client"]),
                           F("kra_pin", "id", ["pin", "kra pin", "tax pin"], pattern=r"[AP]\d{9}[A-Z]"), F("vat", "money", ["vat", "tax"]), F("total", "money", ["grand total", "total due", "amount due", "total"], True)],
                "table": {"name": "line_items", "columns": {"description": ["description", "item", "details", "particulars"], "quantity": ["qty", "quantity", "units"], "unit_price": ["unit price", "price", "rate", "unit cost"], "amount": ["amount", "total", "line total"]}}},
    "receipt": {"fields": [F("receipt_number", "id", ["receipt no", "receipt number", "receipt #", "ref"], True, r"[A-Z0-9][A-Z0-9\-/]{2,20}"), F("date", "date", ["date", "paid on", "date paid"], True), F("received_from", "string", ["received from", "paid by", "student", "payer"]),
                           F("amount", "money", ["amount paid", "amount", "total paid", "total"], True), F("payment_method", "string", ["payment method", "mode of payment", "paid via", "method"]), F("mpesa_code", "id", ["mpesa code", "transaction code", "m-pesa ref"], pattern=r"[A-Z]{2}[A-Z0-9]{8}"), F("purpose", "string", ["being payment for", "payment for", "for", "purpose"])]},
    "fee_structure": {"fields": [F("programme", "string", ["programme", "program", "course", "diploma in", "certificate in"], True), F("academic_year", "string", ["academic year", "year", "intake"], pattern=r"20\d{2}\s?[/\-]\s?(?:20)?\d{2}"), F("tuition", "money", ["tuition", "tuition fee"], True),
                           F("registration", "money", ["registration", "registration fee"]), F("exam_fee", "money", ["examination", "exam fee", "examinations"]), F("total", "money", ["total fees", "total per", "grand total", "total"])]},
    "cv": {"fields": [F("name", "string", ["name", "full name", "curriculum vitae"], True), F("email", "email", ["email", "e-mail"], True), F("phone", "phone", ["phone", "mobile", "tel", "contact"], True), F("location", "string", ["location", "address", "residence"]),
                      F("education", "list", ["education", "academic qualifications"]), F("skills", "list", ["skills", "key skills", "competencies"]), F("referees", "list", ["referees", "references"])]},
    "contract_summary": {"fields": [F("parties", "string", ["between", "parties", "party a"], True), F("effective_date", "date", ["effective date", "dated", "commencement date", "start date"], True), F("end_date", "date", ["end date", "expiry date", "expiration date", "termination date"]),
                                    F("contract_value", "money", ["contract value", "contract sum", "consideration", "total price", "fee"]), F("payment_terms", "string", ["payment terms", "payment"]), F("governing_law", "string", ["governing law", "applicable law", "jurisdiction"])]},
    "memo": {"fields": [F("to", "string", ["to"], True), F("from", "string", ["from"], True), F("date", "date", ["date"], True), F("subject", "string", ["subject", "re"], True)]},
    "purchase_order": {"fields": [F("po_number", "id", ["po no", "po number", "purchase order no", "lpo no", "lpo number"], True, r"[A-Z0-9][A-Z0-9\-/]{2,20}"), F("date", "date", ["date", "order date"], True), F("supplier", "string", ["supplier", "vendor", "to"]),
                                  F("delivery_date", "date", ["delivery date", "deliver by", "required by"]), F("total", "money", ["total", "grand total", "order total"], True)],
                       "table": {"name": "line_items", "columns": {"description": ["description", "item"], "quantity": ["qty", "quantity"], "unit_price": ["unit price", "price", "rate"], "amount": ["amount", "total"]}}},
    "timetable": {"fields": [F("programme", "string", ["programme", "class", "course"], True), F("term", "string", ["term", "semester", "intake"], True), F("venue", "string", ["venue", "room", "location"])],
                  "table": {"name": "sessions", "columns": {"day": ["day"], "time": ["time", "period"], "unit": ["unit", "subject", "course", "module"], "trainer": ["trainer", "lecturer", "tutor"], "room": ["room", "venue"]}}},
}
FILL_SCHEMA = {"type": "object", "required": ["fields"], "properties": {"fields": {"type": "array", "items": {"type": "object", "required": ["name", "value", "quote"], "properties": {"name": {"type": "string"}, "value": {"type": "string"}, "quote": {"type": "string"}}}}}}


def normalise(value: str, type_: str):
    v = value.strip().strip(".,;")
    if type_ == "date":
        iso = parse_date(v)
        return iso, iso is not None
    if type_ == "money":
        m = parse_money(v)
        cur = "USD" if re.search(r"(?i)usd|\$", v) else "KES"
        return ({"amount": m, "currency": cur} if m is not None else None), m is not None
    if type_ == "number":
        n = parse_number(v)
        return n, n is not None
    if type_ == "percent":
        n = parse_number(v)
        return n, n is not None
    if type_ == "email":
        return v.lower(), bool(PATTERNS["email"].fullmatch(v))
    if type_ == "phone":
        d = re.sub(r"\D", "", v)
        ok = bool(re.fullmatch(r"(?:254|0)[17]\d{8}", d))
        return ("+254" + d[-9:]) if ok else v, ok
    return v, bool(v)


def _p(*keys):
    return "|".join(PATTERNS[k].pattern.replace("(?i)", "") for k in keys)


_VALUE_RX = {"date": _p("date_text", "date_iso", "date_slash"), "money": _p("money_kes", "money_other") + r"|\d[\d,]*(?:\.\d+)?",
             "number": r"-?\d[\d,]*(?:\.\d+)?", "email": _p("email"), "phone": _p("phone_ke"), "percent": _p("percent")}


def extract_field(text: str, field: dict, lines: list[tuple[int, str]]) -> dict | None:
    t, labels = field["type"], [l.lower() for l in field["labels"]]
    rx = field.get("pattern")
    for lab in sorted(labels, key=len, reverse=True):
        for start, ln in lines:                                                          # 1) "Label: value"
            m = re.match(rf"(?i)^\s*(?:[-*•]\s*)?{re.escape(lab)}\s*[:=\-–]\s*(?P<v>.+?)\s*$", ln)
            if m:
                raw = m.group("v")
                if t == "list":
                    items = [x.strip() for x in re.split(r"[;,•]", raw) if x.strip()]
                    return {"raw": raw, "value": items, "valid": bool(items), "method": "label-line", "start": start + m.start("v"), "end": start + m.end("v"), "confidence": 0.9}
                if rx:
                    mm = re.search(rx, raw)
                    raw = mm.group(0) if mm else raw
                elif t in _VALUE_RX:
                    mm = re.search(_VALUE_RX[t], raw, re.I)
                    if not mm:
                        continue
                    raw = mm.group(0)
                val, ok = normalise(raw, t)
                pos = start + ln.find(raw, m.start("v") - 0)
                return {"raw": raw, "value": val, "valid": ok, "method": "label-line", "start": pos, "end": pos + len(raw), "confidence": 0.9 if ok else 0.5}
    for lab in sorted(labels, key=len, reverse=True):                                       # 2) label then a value of the right type nearby
        pat = rx or _VALUE_RX.get(t)
        if not pat:
            continue
        m = re.search(rf"\b{re.escape(lab)}\b[^\n]{{0,40}}?({pat})", text, re.I | re.S)
        if m:
            raw = m.group(1)
            val, ok = normalise(raw, t)
            return {"raw": raw, "value": val, "valid": ok, "method": "label-proximity", "start": m.start(1), "end": m.end(1), "confidence": 0.7 if ok else 0.4}
    if t == "list":                                                                           # 3) a section whose heading is the label
        for i, (start, ln) in enumerate(lines):
            if ln.strip().lower().rstrip(":") in labels:
                items = []
                for _, nxt in lines[i + 1:i + 15]:
                    if not nxt.strip():
                        if items:
                            break
                        continue
                    items.append(re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", nxt).strip())
                if items:
                    return {"raw": "\n".join(items), "value": items, "valid": True, "method": "section", "start": start, "end": start + len(ln), "confidence": 0.7}
    pat = rx or _VALUE_RX.get(t)
    if pat and field.get("nth") is not None and not labels == []:                            # 4) nth value of this type anywhere (weak)
        ms = list(re.finditer(pat, text, re.I))
        if len(ms) > field.get("nth", 0) and t in ("email", "phone") :
            m = ms[field.get("nth", 0)]
            val, ok = normalise(m.group(0), t)
            return {"raw": m.group(0), "value": val, "valid": ok, "method": "type-scan", "start": m.start(), "end": m.end(), "confidence": 0.5}
    return None


def extract_table(text: str, structure: dict, spec: dict) -> dict | None:
    for t in tables_from_text(text, structure):
        hdr = [h.strip().lower() for h in t["header"]]
        mapping = {}
        for col, syns in spec["columns"].items():
            j = next((i for i, h in enumerate(hdr) if any(s == h or s in h for s in syns)), None)
            if j is not None:
                mapping[col] = j
        if len(mapping) >= max(2, len(spec["columns"]) - 1):
            rows = []
            for r in t["rows"]:
                if re.search(r"(?i)\btotal\b", " ".join(r[:1])):
                    continue
                row = {}
                for col, j in mapping.items():
                    c = r[j] if j < len(r) else ""
                    n = parse_number(c) if col in ("quantity", "unit_price", "amount") else None
                    row[col] = n if n is not None else c
                rows.append(row)
            return {"name": spec["name"], "rows": rows, "count": len(rows), "start": t["start"], "end": t["end"], "columns": list(mapping)}
    return None


class ExtractService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db, self.llm = app, reader, app.db, DocLLM(app)

    def templates(self, p: Principal) -> list[dict]:
        out = [{"name": k, "fields": [f["name"] for f in v["fields"]], "table": (v.get("table") or {}).get("name"), "builtin": True} for k, v in BUILTIN.items()]
        for r in self.db.query("SELECT name, fields FROM doc_templates WHERE tenant_id=? AND kind='extraction' ORDER BY name", [p.tenant_id]):
            d = jloads(r["fields"], {})
            out.append({"name": r["name"], "fields": [f["name"] for f in d.get("fields", [])], "table": (d.get("table") or {}).get("name"), "builtin": False})
        return out

    @staticmethod
    def validate_fields(fields: list[dict]) -> list[dict]:
        out, seen = [], set()
        for f in fields:
            name = (f.get("name") or "").strip()
            if not re.fullmatch(r"[a-z][a-z0-9_]{0,40}", name):
                raise ValidationError(f"field name '{name}' must be snake_case")
            if name in seen:
                raise ValidationError(f"duplicate field '{name}'")
            if f.get("type", "string") not in TYPES:
                raise ValidationError(f"field '{name}': type must be one of {', '.join(TYPES)}")
            if f.get("pattern"):
                try:
                    re.compile(f["pattern"])
                except re.error as e:
                    raise ValidationError(f"field '{name}': invalid pattern ({e})")
            seen.add(name)
            out.append(F(name, f.get("type", "string"), [str(x) for x in f.get("labels", [])] or None, bool(f.get("required")), f.get("pattern"), int(f.get("nth", 0))))
        return out

    def save_template(self, p: Principal, name: str, fields: list[dict], table: dict | None = None) -> dict:
        if name in BUILTIN:
            raise ValidationError("built-in templates cannot be replaced")
        spec = {"fields": self.validate_fields(fields), **({"table": table} if table else {})}
        self.db.execute("DELETE FROM doc_templates WHERE tenant_id=? AND kind='extraction' AND name=?", [p.tenant_id, name])
        self.db.insert("doc_templates", {"id": new_id("dt"), "tenant_id": p.tenant_id, "name": name, "kind": "extraction", "fields": jdumps(spec), "builtin": 0, "created_by": p.user_id, "created_at": now()})
        return {"name": name, "fields": len(spec["fields"])}

    def _spec(self, p, template, fields):
        if fields:
            return {"fields": self.validate_fields(fields)}
        if template in BUILTIN:
            return BUILTIN[template]
        r = self.db.one("SELECT fields FROM doc_templates WHERE tenant_id=? AND kind='extraction' AND name=?", [p.tenant_id, template])
        if not r:
            raise NotFound(f"template '{template}' not found")
        return jloads(r["fields"], {})

    def extract(self, p: Principal, file_id: str, *, template: str | None = None, fields: list[dict] | None = None, use_model: bool = False) -> dict:
        if not template and not fields:
            raise ValidationError("give a template name or a list of fields")
        f = self.reader.load(p, file_id)
        spec = self._spec(p, template, fields)
        text = f["text"]
        lines, pos = [], 0
        for ln in text.split("\n"):
            lines.append((pos, ln)); pos += len(ln) + 1
        out, missing = {}, []
        for fd in spec["fields"]:
            r = extract_field(text, fd, lines)
            if r:
                out[fd["name"]] = {k: v for k, v in r.items()} | {"type": fd["type"]}
            else:
                missing.append(fd)
        model_meta = None
        if use_model and missing:
            desc = "; ".join(f"{m['name']} ({m['type']})" for m in missing)
            res = self.llm.structured(p, "extract-fields", f"Find these fields in the DOCUMENT: {desc}. For each field you can find give 'value' and 'quote' (an exact quotation from the DOCUMENT containing the value). Omit fields that are not stated.",
                                      FILL_SCHEMA, context="DOCUMENT:\n" + text[:12000], classification=f["classification"], soft=True, max_tokens=900)
            model_meta = res.meta()
            by = {m["name"]: m for m in missing}
            for item in (res.data or {}).get("fields", []) if isinstance(res.data, dict) else []:
                fd = by.get(item.get("name"))
                hit = find_quote(text, item.get("quote", "")) if fd else None
                if fd and hit and item.get("value", "").strip() and item["value"].strip().lower() in text[hit[0]:hit[1]].lower():
                    val, ok = normalise(item["value"], fd["type"]) if fd["type"] != "list" else ([x.strip() for x in item["value"].split(",")], True)
                    out[fd["name"]] = {"raw": item["value"], "value": val, "valid": ok, "method": "model-verified", "start": hit[0], "end": hit[1], "confidence": 0.6, "type": fd["type"]}
        tab = extract_table(text, f["structure"], spec["table"]) if spec.get("table") else None
        required_missing = [fd["name"] for fd in spec["fields"] if fd.get("required") and (fd["name"] not in out or not out[fd["name"]]["valid"])]
        rep = {"file_id": file_id, "template": template, "fields": out, "table": tab, "missing": [fd["name"] for fd in spec["fields"] if fd["name"] not in out], "required_missing": required_missing,
               "complete": not required_missing, "coverage": round(len(out) / max(1, len(spec["fields"])), 3), "model": model_meta}
        self.reader.history.record(p.tenant_id, file_id, "extract_fields", actor=p.user_id, params={"template": template, "use_model": use_model}, result={"found": len(out), "missing": rep["missing"]},
                                   model=(model_meta or {}).get("model"), tokens_in=(model_meta or {}).get("tokens", {}).get("in", 0), tokens_out=(model_meta or {}).get("tokens", {}).get("out", 0))
        return rep

    def extract_many(self, p: Principal, file_ids: list[str], *, template: str, use_model: bool = False, fmt: str = "json") -> dict:
        if not 1 <= len(file_ids) <= 50:
            raise ValidationError("give between 1 and 50 documents")
        rows = []
        for fid in file_ids:
            r = self.extract(p, fid, template=template, use_model=use_model)
            rows.append({"file_id": fid, **{k: (v["value"]["amount"] if isinstance(v["value"], dict) else v["value"]) for k, v in r["fields"].items()}, "_complete": r["complete"]})
        cols = sorted({k for r in rows for k in r if not k.startswith("_") and k != "file_id"})
        out = {"template": template, "count": len(rows), "columns": ["file_id"] + cols, "rows": rows}
        if fmt == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(out["columns"])
            for r in rows:
                w.writerow([r.get(c, "") if not isinstance(r.get(c), list) else "; ".join(r[c]) for c in out["columns"]])
            out["csv"] = buf.getvalue()
        return out
