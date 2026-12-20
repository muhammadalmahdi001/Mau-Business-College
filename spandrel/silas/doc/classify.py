"""DOC007 Document Classification.

Two independent classifications per document:

* type        - rule cues (checklist cues + the knowledge-base classifier), a Naive Bayes model learned from labels users give to the college's own documents
                (cross-validated, stored per tenant and taxonomy), or zero-shot by the model over a label set you supply (the answer must quote text that is in the document)
* sensitivity - what the document exposes: national ID numbers, KRA PINs, phone numbers, e-mails, grades and discipline, salaries, medical terms.  The result is a recommended
                classification (public/internal/confidential/restricted) with reasons; it can only ever *raise* a document's classification, and only for its admin.
"""
from __future__ import annotations
import re
from collections import Counter

from ..ai.textkit import NaiveBayes, PATTERNS, find_quote
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads
from ..errors import NotFound, ValidationError
from .checks import guess_checklist
from .common import CLASS_ORDER, DocLLM, higher_class

SENSITIVE_TERMS = {
    "grades": r"\b(?:transcript|grade|gpa|marks? obtained|results? slip|retake|supplementary exam)\b",
    "discipline": r"\b(?:disciplinary|expelled|suspension|misconduct|plagiarism case|warning letter)\b",
    "salary": r"\b(?:salary|payslip|net pay|gross pay|remuneration|paye|payroll)\b",
    "medical": r"\b(?:diagnos\w+|prescription|medical report|hiv|pregnan\w+|disability|sick leave)\b",
    "financial_account": r"\b(?:account number|a/c no|bank account|paybill|till number|mpesa code)\b",
    "legal": r"\b(?:confidential|privileged|without prejudice|non-disclosure|nda)\b",
}
ZERO_SHOT_SCHEMA = {"type": "object", "required": ["label", "confidence", "evidence"], "properties": {"label": {"type": "string"}, "confidence": {"type": "number", "minimum": 0, "maximum": 1}, "evidence": {"type": "string"}}}


def sensitivity(text: str) -> dict:
    ids = len(PATTERNS["national_id"].findall(text))
    pins = len(PATTERNS["kra_pin"].findall(text))
    phones = len(set(PATTERNS["phone_ke"].findall(text)))
    mails = len(set(PATTERNS["email"].findall(text)))
    terms = {k: len(re.findall(rx, text, re.I)) for k, rx in SENSITIVE_TERMS.items()}
    terms = {k: v for k, v in terms.items() if v}
    reasons, level = [], "public"

    def raise_to(l, why):
        nonlocal level
        level = higher_class(level, l)
        reasons.append({"level": l, "reason": why})
    if ids:
        raise_to("restricted", f"{ids} national ID number(s)")
    if pins:
        raise_to("restricted", f"{pins} KRA PIN(s)")
    if terms.get("medical"):
        raise_to("restricted", "medical information")
    if terms.get("financial_account"):
        raise_to("confidential", "financial account details")
    if terms.get("salary"):
        raise_to("confidential", "salary or payroll information")
    if terms.get("grades") or terms.get("discipline"):
        raise_to("confidential", "student results or discipline")
    if terms.get("legal"):
        raise_to("confidential", "legal or confidentiality markers")
    if phones >= 5 or mails >= 5:
        raise_to("confidential", f"{phones} phone numbers and {mails} e-mail addresses (contact list)")
    elif phones or mails:
        raise_to("internal", "personal contact details")
    if not reasons:
        raise_to("internal", "no sensitive markers found; internal is the safe default")
        level = "internal"
    return {"recommended": level, "reasons": reasons, "counts": {"national_ids": ids, "kra_pins": pins, "phones": phones, "emails": mails, **terms}}


class ClassifyService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db, self.llm = app, reader, app.db, DocLLM(app)

    # ---- learned classifier
    def label(self, p: Principal, file_id: str, label: str, *, taxonomy: str = "doctype") -> dict:
        f = self.reader.load(p, file_id, "edit")
        label = label.strip().lower()
        if not re.fullmatch(r"[a-z0-9][a-z0-9 _\-]{1,40}", label):
            raise ValidationError("label must be 2-41 characters (letters, digits, space, _ or -)")
        self.db.execute("DELETE FROM doc_labels WHERE tenant_id=? AND file_id=? AND taxonomy=?", [p.tenant_id, file_id, taxonomy])
        self.db.insert("doc_labels", {"tenant_id": p.tenant_id, "file_id": file_id, "taxonomy": taxonomy, "label": label, "created_by": p.user_id, "created_at": now()})
        if taxonomy == "doctype":
            self.db.update("doc_files", {"label": label}, "id=?", [file_id])
        self.reader.history.record(p.tenant_id, file_id, "label", actor=p.user_id, params={"taxonomy": taxonomy}, result={"label": label})
        return {"file_id": file_id, "taxonomy": taxonomy, "label": label}

    def train(self, p: Principal, *, taxonomy: str = "doctype", min_per_class: int = 2) -> dict:
        rows = self.db.query("SELECT file_id, label FROM doc_labels WHERE tenant_id=? AND taxonomy=?", [p.tenant_id, taxonomy])
        texts, labels = [], []
        for r in rows:
            if self.reader.acl.can(p, r["file_id"], "view"):
                f = self.db.one("SELECT title, text FROM doc_files WHERE id=?", [r["file_id"]])
                if f:
                    texts.append(f["title"] + "\n" + f["text"][:20000]); labels.append(r["label"])
        counts = Counter(labels)
        usable = {l for l, n in counts.items() if n >= min_per_class}
        if len(usable) < 2:
            raise ValidationError(f"need at least two labels with {min_per_class}+ documents each (have {dict(counts)})")
        keep = [(t, l) for t, l in zip(texts, labels) if l in usable]
        texts, labels = [k[0] for k in keep], [k[1] for k in keep]
        correct = 0
        for i in range(len(texts)):                                         # leave-one-out accuracy
            nb = NaiveBayes().fit(texts[:i] + texts[i + 1:], labels[:i] + labels[i + 1:])
            pred = next(iter(nb.predict_proba(texts[i])), None)
            correct += pred == labels[i]
        nb = NaiveBayes().fit(texts, labels)
        stats = {"documents": len(texts), "labels": dict(Counter(labels)), "loo_accuracy": round(correct / len(texts), 3)}
        self.db.execute("DELETE FROM doc_classifiers WHERE tenant_id=? AND taxonomy=?", [p.tenant_id, taxonomy])
        self.db.insert("doc_classifiers", {"tenant_id": p.tenant_id, "taxonomy": taxonomy, "model": jdumps(nb.to_dict()), "stats": jdumps(stats), "trained_at": now()})
        self.app.audit.record("doc.classifier_trained", actor=p.user_id, tenant_id=p.tenant_id, detail={"taxonomy": taxonomy, **stats})
        return {"taxonomy": taxonomy, **stats}

    def _learned(self, p, taxonomy, f) -> dict | None:
        r = self.db.one("SELECT model, stats, trained_at FROM doc_classifiers WHERE tenant_id=? AND taxonomy=?", [p.tenant_id, taxonomy])
        if not r:
            return None
        nb = NaiveBayes.from_dict(jloads(r["model"], {}))
        probs = nb.predict_proba(f["title"] + "\n" + f["text"][:20000])
        if not probs:
            return None
        top = next(iter(probs.items()))
        return {"label": top[0], "confidence": top[1], "method": "learned", "alternatives": [{"label": k, "confidence": v} for k, v in list(probs.items())[1:4]], "model_stats": jloads(r["stats"], {})}

    def classify(self, p: Principal, file_id: str, *, taxonomy: str = "doctype", labels: list[str] | None = None, use_model: bool = False, apply: bool = False) -> dict:
        f = self.reader.load(p, file_id)
        result, model_meta = None, None
        if labels and use_model:
            res = self.llm.structured(p, "classify", f"Choose the single best label for the DOCUMENT from: {', '.join(labels)}. 'evidence' must be an exact quotation from the DOCUMENT that supports the choice.",
                                      ZERO_SHOT_SCHEMA, context="DOCUMENT:\n" + f["text"][:8000], classification=f["classification"], soft=True, max_tokens=300,
                                      validators=[lambda d: [] if d.get("label") in labels else [f"label must be one of {labels}"]])
            d = res.data if isinstance(res.data, dict) else {}
            ev = find_quote(f["text"], d.get("evidence", "")) if d else None
            if d.get("label") in labels and ev:
                result = {"label": d["label"], "confidence": round(min(float(d.get("confidence", 0.5)), 0.95), 2), "method": "zero-shot-model", "evidence": {"start": ev[0], "end": ev[1], "text": f["text"][ev[0]:ev[1]]}, "alternatives": []}
            model_meta = res.meta()
        if result is None:
            result = self._learned(p, taxonomy, f)
        if result is None:
            cues = guess_checklist(f["title"], f["text"])
            kno = getattr(self.app, "knowledge", None)
            if cues and cues[0][1] >= 0.35:
                result = {"label": cues[0][0].replace("_", " "), "confidence": cues[0][1], "method": "rules", "alternatives": [{"label": k.replace("_", " "), "confidence": v} for k, v in cues[1:4]]}
            elif kno is not None:
                from ..knowledge.repository import classify_document
                dt = classify_document(f["title"], f["text"][:4000])
                result = {"label": dt[0], "confidence": dt[1], "method": "knowledge-rules", "alternatives": []} if dt and dt[0] else None
        if result is None:
            result = {"label": "unclassified", "confidence": 0.0, "method": "none", "alternatives": []}
        sens = sensitivity(f["text"])
        applied = {}
        if apply:
            f2 = self.reader.load(p, file_id, "admin")
            if CLASS_ORDER.index(sens["recommended"]) > CLASS_ORDER.index(f2["classification"]):
                applied["classification"] = self.reader.acl.set_classification(p, file_id, sens["recommended"])
            if taxonomy == "doctype" and result["label"] != "unclassified":
                self.db.update("doc_files", {"label": result["label"]}, "id=?", [file_id])
                applied["label"] = result["label"]
        self.reader.history.record(p.tenant_id, file_id, "classify", actor=p.user_id, params={"taxonomy": taxonomy, "use_model": use_model}, result={"label": result["label"], "method": result["method"], "sensitivity": sens["recommended"]},
                                   model=(model_meta or {}).get("model"), tokens_in=(model_meta or {}).get("tokens", {}).get("in", 0), tokens_out=(model_meta or {}).get("tokens", {}).get("out", 0))
        return {"file_id": file_id, "taxonomy": taxonomy, "type": result, "sensitivity": {**sens, "current": f["classification"], "would_raise": CLASS_ORDER.index(sens["recommended"]) > CLASS_ORDER.index(f["classification"])}, "applied": applied}

    def models(self, p: Principal) -> list[dict]:
        return [{"taxonomy": r["taxonomy"], "trained_at": r["trained_at"], **jloads(r["stats"], {})} for r in self.db.query("SELECT taxonomy, stats, trained_at FROM doc_classifiers WHERE tenant_id=?", [p.tenant_id])]
