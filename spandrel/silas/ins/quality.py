"""INS017 Quality Assurance Assistant.

Quality frameworks (TVETA, CUE, KNEC, ISO 21001, the college's own quality manual ...) are approved records: one ``qa_standard`` per clause with the requirement, the evidence it
needs, key phrases and how often the evidence must be refreshed.  Evidence the college holds is recorded as ``qa_evidence`` and goes through the same approval as any record, so
"compliant" always means *a named approver accepted dated evidence*.

* ``assess_document`` reads a document (text or a knowledge-base document) and reports, per clause, whether the document addresses it, with the sentences that show it - a gap analysis,
  not a verdict of compliance;
* ``compliance_summary`` combines approved, unexpired evidence into a per-clause status and an overall percentage;
* ``audit_plan`` spreads the clauses over the months according to how often each needs review, balancing the monthly load.
"""
from __future__ import annotations

import datetime as dt
import math
import re

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import Finding, as_list, choice_field, clip, date_field, day_start, fmt_date, need, norm, num_field, record_source, sentences, text_field, to_date, toks
from .records import KindSpec, Rec, RecordStore

FREQUENCIES = {"annual": 12, "biannual": 6, "quarterly": 3, "monthly": 1, "once": 0}
SATISFIED_MIN = 0.6


def validate_standard(d: dict) -> dict:
    out = {"framework": text_field(d, "framework", max_len=60), "clause": text_field(d, "clause", max_len=40), "requirement": text_field(d, "requirement", max_len=1500),
           "area": text_field(d, "area", max_len=80, required=False), "evidence_types": [clip(x, 120) for x in as_list(d.get("evidence_types"), "evidence_types")],
           "keywords": [x.strip().lower() for x in as_list(d.get("keywords"), "keywords")], "must_have": [x.strip().lower() for x in as_list(d.get("must_have"), "must_have")],
           "frequency": choice_field(d, "frequency", FREQUENCIES, default="annual"), "owner": text_field(d, "owner", max_len=120, required=False), "mandatory": bool(d.get("mandatory", True))}
    need(out["keywords"] or out["must_have"], "give keywords or must_have phrases so documents can be checked against this clause")
    return out


def validate_evidence(d: dict) -> dict:
    out = {"framework": text_field(d, "framework", max_len=60), "clause": text_field(d, "clause", max_len=40), "description": text_field(d, "description", max_len=800), "document_ref": text_field(d, "document_ref", max_len=300, required=False),
           "owner": text_field(d, "owner", max_len=120, required=False)}
    ev = date_field(d, "evidence_date")
    vu = date_field(d, "valid_until", required=False)
    need(vu is None or vu >= ev, "valid_until is before the evidence date")
    need(ev <= now() + 86400, "the evidence date is in the future")
    out["evidence_date"], out["valid_until"] = ev, vu
    return out


class QualityService:
    def __init__(self, app, store: RecordStore):
        self.app, self.store = app, store
        store.register_kind(KindSpec("qa_standard", "Quality standard clause", validate_standard, search_fields=("framework", "clause", "requirement", "area", "keywords", "evidence_types"),
                                     description="One clause of a quality framework with the evidence it needs.",
                                     example={"framework": "TVETA", "clause": "4.2", "requirement": "The institution has a documented examination moderation process.", "keywords": ["moderation", "external examiner"], "must_have": ["moderation"], "frequency": "annual"}))
        store.register_kind(KindSpec("qa_evidence", "Quality evidence", validate_evidence, search_fields=("framework", "clause", "description", "document_ref"),
                                     description="Dated evidence that a clause is met; accepted by an approver.", example={"framework": "TVETA", "clause": "4.2", "description": "Moderation report Term 2", "evidence_date": "2026-08-30", "valid_until": "2027-08-30"}))

    # ------------------------------------------------------------------ standards
    def standards(self, tenant_id: str, framework: str | None = None) -> list[Rec]:
        recs = self.store.live(tenant_id, "qa_standard")
        return [r for r in recs if not framework or r.data["framework"].lower() == framework.lower()]

    def frameworks(self, p: Principal) -> list[dict]:
        by: dict[str, int] = {}
        for r in self.standards(p.tenant_id):
            by[r.data["framework"]] = by.get(r.data["framework"], 0) + 1
        return [{"framework": k, "clauses": v} for k, v in sorted(by.items())]

    def checklist(self, p: Principal, framework: str, area: str | None = None) -> dict:
        recs = [r for r in self.standards(p.tenant_id, framework) if not area or area.lower() in r.data["area"].lower()]
        need(recs, f"no approved clauses for framework '{framework}'" + (f" and area '{area}'" if area else ""))
        items = [{"clause": r.data["clause"], "requirement": r.data["requirement"], "area": r.data["area"] or None, "evidence_needed": r.data["evidence_types"], "frequency": r.data["frequency"], "owner": r.data["owner"] or None} for r in recs]
        items.sort(key=lambda x: [int(t) if t.isdigit() else t for t in re.split(r"[.\-]", x["clause"])])
        return {"framework": framework, "area": area, "items": items, "count": len(items)}

    # ------------------------------------------------------------------ document gap analysis
    def assess_text(self, p: Principal, text: str, framework: str, *, area: str | None = None) -> dict:
        need(text and len(text) >= 80, "the document text is too short to assess")
        sents = sentences(text)
        recs = [r for r in self.standards(p.tenant_id, framework) if not area or area.lower() in r.data["area"].lower()]
        need(recs, f"no approved clauses for framework '{framework}'")
        rows = []
        lowered = [(s, norm(s)) for s in sents]
        for r in recs:
            d = r.data
            kws, must = d["keywords"], d["must_have"]
            hit_sents, found_kw = [], set()
            for s, ls in lowered:
                matched = [k for k in kws + must if re.search(rf"(?<![a-z0-9]){re.escape(k)}", ls)]
                if matched:
                    found_kw.update(matched)
                    hit_sents.append((len(matched), s))
            must_ok = all(any(re.search(rf"(?<![a-z0-9]){re.escape(m)}", ls) for _, ls in lowered) for m in must) if must else True
            cover = len(found_kw) / max(1, len(set(kws + must)))
            status = "addressed" if must_ok and cover >= SATISFIED_MIN else "partly_addressed" if found_kw else "not_addressed"
            if status == "addressed" and any(w in norm(d["requirement"]) for w in ("review", "annual")) and not re.search(r"\b(review|reviewed|annual|every|each)\b", " ".join(norm(s) for _, s in hit_sents[:5])):
                status = "partly_addressed"
            hit_sents.sort(key=lambda x: -x[0])
            rows.append({"clause": d["clause"], "requirement": d["requirement"], "status": status, "coverage": round(cover, 2), "missing_phrases": [m for m in must if not any(m in ls for _, ls in lowered)],
                         "evidence": [clip(s, 220) for _, s in hit_sents[:2]], "owner": d["owner"] or None})
        counts = {k: sum(1 for r in rows if r["status"] == k) for k in ("addressed", "partly_addressed", "not_addressed")}
        extras = {"has_review_date": bool(re.search(r"(?i)\b(review(?:ed)? (?:date|on|by|annually)|next review|date of review)\b", text)), "has_owner": bool(re.search(r"(?i)\b(owner|responsible|approved by|prepared by)\b", text)),
                  "has_version": bool(re.search(r"(?i)\b(version|v\d+(?:\.\d+)?|revision)\b", text))}
        rows.sort(key=lambda r: [int(t) if t.isdigit() else t for t in re.split(r"[.\-]", r["clause"])])
        return {"framework": framework, "clauses_checked": len(rows), **counts, "percent_addressed": round(100 * counts["addressed"] / len(rows), 1), "document_control": extras,
                "clauses": rows, "notice": "A gap analysis of the document's wording against each clause. It is not an audit finding; evidence must still be accepted by the Quality Assurance Office."}

    def assess_document(self, p: Principal, document_id: str, framework: str, *, area: str | None = None) -> dict:
        p.require("ins.trainer")
        kn = self.app.knowledge
        text = kn.repo.document_text(p, document_id)
        doc = kn.repo.get_document(p, document_id)
        res = self.assess_text(p, text, framework, area=area)
        res["document"] = {"id": document_id, "title": doc.get("title"), "version": doc.get("current_version")}
        return res

    # ------------------------------------------------------------------ evidence and compliance
    def add_evidence(self, p: Principal, framework: str, clause: str, description: str, evidence_date: str, *, document_ref: str = "", valid_until: str | None = None, submit: bool = True) -> dict:
        p.require("ins.manage")
        std = next((r for r in self.standards(p.tenant_id, framework) if r.data["clause"] == clause), None)
        if std is None:
            raise NotFound(f"no approved clause {clause} in {framework}")
        key = f"{framework}-{clause}-{evidence_date}"
        return self.store.put(p, "qa_evidence", key, {"framework": framework, "clause": clause, "description": description, "document_ref": document_ref, "evidence_date": evidence_date, "valid_until": valid_until,
                                                      "owner": std.data["owner"]}, title=f"{framework} {clause}: {clip(description, 80)}", submit=submit)

    def _evidence_for(self, tenant_id: str, framework: str) -> dict[str, list[Rec]]:
        out: dict[str, list[Rec]] = {}
        for r in self.store.live(tenant_id, "qa_evidence", any_date=True):
            if r.data["framework"].lower() == framework.lower():
                out.setdefault(r.data["clause"], []).append(r)
        for v in out.values():
            v.sort(key=lambda r: -r.data["evidence_date"])
        return out

    def compliance_summary(self, p: Principal, framework: str, *, at: float | None = None) -> dict:
        p.require("ins.trainer")
        t = at if at is not None else now()
        stds = self.standards(p.tenant_id, framework)
        need(stds, f"no approved clauses for framework '{framework}'")
        ev = self._evidence_for(p.tenant_id, framework)
        rows = []
        for s in stds:
            d = s.data
            latest = ev.get(d["clause"], [None])[0]
            months = FREQUENCIES[d["frequency"]]
            if latest is None:
                status, due = "no_evidence", None
            else:
                e = latest.data
                expiry = e["valid_until"] or (e["evidence_date"] + months * 30.4375 * 86400 if months else None)
                if expiry is not None and expiry < t:
                    status, due = "expired", expiry
                elif expiry is not None and expiry - t < 30 * 86400:
                    status, due = "due_soon", expiry
                else:
                    status, due = "compliant", expiry
            rows.append({"clause": d["clause"], "area": d["area"] or None, "requirement": clip(d["requirement"], 160), "mandatory": d["mandatory"], "status": status, "latest_evidence": latest.title if latest else None,
                         "evidence_date": fmt_date(latest.data["evidence_date"], weekday=False) if latest else None, "expires": fmt_date(due, weekday=False) if due else None, "owner": d["owner"] or None})
        counts: dict[str, int] = {}
        for r in rows:
            counts[r["status"]] = counts.get(r["status"], 0) + 1
        mand = [r for r in rows if r["mandatory"]]
        ok = sum(1 for r in mand if r["status"] in ("compliant", "due_soon"))
        by_area: dict[str, list[int]] = {}
        for r in rows:
            a = by_area.setdefault(r["area"] or "general", [0, 0])
            a[1] += 1
            a[0] += r["status"] in ("compliant", "due_soon")
        rows.sort(key=lambda r: [int(x) if x.isdigit() else x for x in re.split(r"[.\-]", r["clause"])])
        return {"framework": framework, "as_of": fmt_date(t), "clauses": len(rows), "counts": counts, "percent_compliant": round(100 * ok / len(mand), 1) if mand else None,
                "by_area": {k: {"compliant": v[0], "total": v[1], "percent": round(100 * v[0] / v[1], 1)} for k, v in sorted(by_area.items())},
                "gaps": [r for r in rows if r["status"] in ("no_evidence", "expired")], "due_soon": [r for r in rows if r["status"] == "due_soon"], "rows": rows}

    def audit_plan(self, p: Principal, framework: str, *, start: str | None = None, months: int = 12) -> dict:
        p.require("ins.manage")
        need(1 <= months <= 24, "months must be 1 to 24")
        stds = self.standards(p.tenant_id, framework)
        need(stds, f"no approved clauses for framework '{framework}'")
        s = to_date(date_field({"d": start or to_date(now()).replace(day=1).isoformat()}, "d"))
        s = s.replace(day=1)
        load = [0] * months
        plan: dict[int, list[dict]] = {i: [] for i in range(months)}
        ev = self._evidence_for(p.tenant_id, framework)
        order = sorted(stds, key=lambda r: (FREQUENCIES[r.data["frequency"]] or 99, r.data["clause"]))
        for r in order:
            every = FREQUENCIES[r.data["frequency"]]
            latest = ev.get(r.data["clause"], [None])[0]
            first = 0
            if latest is not None and every:
                due = to_date(latest.data["evidence_date"]) + dt.timedelta(days=int(every * 30.4375))
                first = max(0, (due.year - s.year) * 12 + due.month - s.month)
            slots = range(first, months, every) if every else [first] if first < months else []
            if every and first >= months:
                continue
            for i, m in enumerate(slots):
                window = [x for x in range(m, min(months, m + max(1, every // 2 if every else 3)))] or [m]
                pick = min(window, key=lambda x: (load[x], x))
                load[pick] += 1
                plan[pick].append({"clause": r.data["clause"], "area": r.data["area"] or None, "owner": r.data["owner"] or None, "frequency": r.data["frequency"], "reason": "no evidence yet" if latest is None else "refresh due"})
        out = []
        for i in range(months):
            y, m = s.year + (s.month - 1 + i) // 12, (s.month - 1 + i) % 12 + 1
            out.append({"month": f"{y}-{m:02d}", "reviews": len(plan[i]), "clauses": plan[i]})
        return {"framework": framework, "start": s.isoformat(), "months": out, "total_reviews": sum(load), "busiest_month": max(out, key=lambda x: x["reviews"])["month"] if out else None}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        fws = {r.data["framework"] for r in self.standards(p.tenant_id)}
        named = next((f for f in fws if f.lower() in n), None)
        if named and re.search(r"\b(status|compliance|compliant|gaps?|how are we)\b", n) and p.can("ins.trainer"):
            cs = self.compliance_summary(p, named)
            out.append(Finding("quality", "compliance", f"{named}: {cs['percent_compliant']}% of mandatory clauses have current approved evidence; " + ", ".join(f"{v} {k.replace('_', ' ')}" for k, v in cs["counts"].items()) + ".", {"percent": cs["percent_compliant"]},
                               {"type": "record", "kind": "qa_standard", "key": named, "version": None, "title": f"{named} compliance"}, confidence=0.85))
            return out
        qt = set(toks(question))
        scored = []
        for r in self.standards(p.tenant_id):
            hay = set(toks(r.search_text))
            s = len(qt & hay) / max(1, len(qt))
            if named and r.data["framework"] != named:
                continue
            if s >= 0.4:
                scored.append((s, r))
        scored.sort(key=lambda x: -x[0])
        for s, r in scored[:3]:
            d = r.data
            out.append(Finding("quality", "standard", f"{d['framework']} clause {d['clause']}: {d['requirement']}" + (f" Evidence: {', '.join(d['evidence_types'])}." if d["evidence_types"] else "") + f" Reviewed {d['frequency']}.", {"clause": d["clause"]}, record_source(r), confidence=min(0.9, 0.4 + s / 1.5)))
        return out
