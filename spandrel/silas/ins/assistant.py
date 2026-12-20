"""INS001 Institutional AI Assistant - the single entry point that answers a question about the college.

Pipeline for one question
    1. safety: crisis language gets a human referral and nothing else; requests for another person's records are refused; the question is scrubbed of personal identifiers before it is logged
    2. FAQ: an approved, current FAQ entry that matches closely answers at once (and counts as deflection)
    3. routing: which domain(s) the question is about (router.py), with a follow-up carried over from the same session
    4. structured answers: the domain services answer from approved records (calendar, programmes, fees ...) - exact figures and dates
    5. documents: policy/handbook questions, and any question the records could not answer, are answered from approved knowledge-base documents with clause and version
    6. composition: the answer is assembled from those findings only.  An optional model re-wording is accepted only if it adds no number, date, amount, e-mail, phone or web address that is not already in the findings
    7. abstention: when nothing reliable was found the assistant says so and names the office to ask, with its contact details from the service directory

No answer is produced from model knowledge.  If no finding exists, the answer says that.
"""
from __future__ import annotations

import re
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NoModelAvailable, NotFound, ServiceUnavailable, ValidationError
from ..models.base import ChatMessage
from .common import DOMAINS, Finding, asks_other_persons_record, clip, fmt_date, is_crisis, norm, PERSONAL_RECORD_RX, strip_pii
from .router import DomainRouter, Routing

NUM_RX = re.compile(r"\d[\d,]*(?:\.\d+)?")
CONTACT_RX = re.compile(r"(?i)https?://\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+?254|0)[17]\d{8}")
SW_WORDS = frozenset("ni na kwa ya wa je nini lini wapi gani jinsi naweza nawezaje ada mtihani muhula chuo ombi kozi tafadhali nataka sijui hapana ndiyo asante mimi yangu".split())
MIN_ANSWER_CONFIDENCE = 0.5

FOLLOW_UPS = {
    "calendar": ["Which deadlines are coming up?", "What is the date of the examinations?", "Add these dates to my calendar"],
    "programme": ["What are the entry requirements?", "What are the fees?", "Which units are in the first term?"],
    "course": ["What are the prerequisites?", "How is this unit assessed?", "Which programmes include this unit?"],
    "admission": ["What documents do I need?", "When is the next intake?", "Is there an alternative route?"],
    "registration": ["Can I still register late?", "Which units should I register this term?", "What documents must I bring?"],
    "examination": ["What must I bring to the examination?", "What happens if I miss an examination?", "How do I appeal a result?"],
    "assessment": ["What is the pass mark?", "How is the final grade calculated?", "What exam mark do I need to pass?"],
    "fees": ["Can I pay in instalments?", "What is the refund policy?", "How do I pay?"],
    "policy": ["What is the penalty?", "Who can I complain to?", "When did this policy take effect?"],
    "handbook": ["Where do I get a replacement student ID?", "Which office handles this?"],
}


class InstitutionalAssistant:
    def __init__(self, app, ins):
        self.app, self.ins, self.db = app, ins, app.db

    # ------------------------------------------------------------------ helpers
    def _handlers(self, domain: str):
        i = self.ins
        reg = {
            "calendar": lambda p, q, e, at: i.calendar.findings(p, q, e, at=at),
            "programme": lambda p, q, e, at: i.programmes.findings_programme(p, q, e),
            "course": lambda p, q, e, at: i.programmes.findings_course(p, q, e),
            "admission": lambda p, q, e, at: i.admissions.findings(p, q, e),
            "registration": lambda p, q, e, at: i.registration.findings(p, q, e),
            "examination": lambda p, q, e, at: i.exams.findings_exam(p, q, e),
            "assessment": lambda p, q, e, at: i.exams.findings_assessment(p, q, e),
            "fees": lambda p, q, e, at: i.fees.findings(p, q, e),
        }
        for name, attr, fn in (("student_support", "desks", "findings_student"), ("trainer_support", "desks", "findings_trainer"), ("registrar", "desks", "findings_registrar"), ("library", "library", "findings"),
                               ("ict", "ict", "findings"), ("quality", "quality", "findings"), ("reporting", "reporting", "findings"), ("admin_docs", "admindocs", "findings"),
                               ("announcement", "announcements", "findings"), ("navigation", "navigation", "findings"), ("workflow", "processes", "findings"), ("decision", "decisions", "findings")):
            svc = getattr(i, attr, None)
            if svc is not None and hasattr(svc, fn):
                reg[name] = (lambda s, f: lambda p, q, e, at: getattr(s, f)(p, q, e))(svc, fn)
        return reg.get(domain)

    def _office(self, tenant_id: str, domain: str) -> dict:
        name = DOMAINS[domain]["office"]
        nav = getattr(self.ins, "navigation", None)
        info = nav.office_info(tenant_id, name) if nav else None
        return info or {"name": name, "contact": None}

    @staticmethod
    def _is_swahili(text: str) -> bool:
        w = re.findall(r"[a-z]+", text.lower())
        return len(w) > 0 and sum(x in SW_WORDS for x in w) / len(w) >= 0.25

    def _previous_domain(self, p: Principal, session_id: str | None) -> str | None:
        if not session_id:
            return None
        row = self.db.one("SELECT domain FROM ins_questions WHERE tenant_id=? AND user_id=? AND session_id=? AND status IN ('answered','partial') ORDER BY created_at DESC LIMIT 1", [p.tenant_id, p.user_id, session_id])
        return row["domain"] if row else None

    # ------------------------------------------------------------------ composition
    @staticmethod
    def compose(findings: list[Finding], *, intro: str = "") -> str:
        structured = [f for f in findings if f.structured]
        docs = [f for f in findings if not f.structured]
        lines: list[str] = []
        seen: set[str] = set()
        for f in structured:
            if f.text not in seen:
                seen.add(f.text)
                lines.append(f.text)
        if docs:
            lines.append("From the college's approved documents:" if structured else "According to the college's approved documents:")
            for f in docs:
                if f.text not in seen:
                    seen.add(f.text)
                    lines.append("• " + f.text)
        return ((intro + "\n\n") if intro else "") + "\n".join(lines)

    def _allowed_tokens(self, findings: list[Finding], extra: str = "") -> set[str]:
        blob = " ".join(f.text for f in findings) + " " + extra
        return {n.replace(",", "") for n in NUM_RX.findall(blob)} | {c.lower() for c in CONTACT_RX.findall(blob)}

    def validate_rewrite(self, rewritten: str, findings: list[Finding], question: str) -> list[str]:
        allowed = self._allowed_tokens(findings, question)
        problems = []
        for n in NUM_RX.findall(rewritten):
            if n.replace(",", "") not in allowed:
                problems.append(f"new number '{n}'")
        for c in CONTACT_RX.findall(rewritten):
            if c.lower() not in allowed:
                problems.append(f"new contact or address '{c}'")
        if len(rewritten) > 3 * max(400, sum(len(f.text) for f in findings)):
            problems.append("much longer than the findings")
        return problems

    def _rephrase(self, p: Principal, question: str, findings: list[Finding], language: str | None) -> tuple[str | None, dict]:
        facts = "\n".join(f"- {f.text}" for f in findings)
        lang = {"sw": "Kiswahili", "en": "English"}.get(language or "en", "English")
        msgs = [ChatMessage("system", "You rewrite verified facts from a college's approved records into a short, friendly answer. Use ONLY the facts given. Do not add numbers, dates, amounts, names, "
                                      "contacts or links that are not in the facts. If the facts do not answer the question, say so. " f"Answer in {lang}."),
                ChatMessage("user", f"Question: {question}\n\nVerified facts:\n{facts}\n\nWrite the answer.")]
        try:
            res = self.app.models.chat(p, msgs, task="chat", classification="internal", max_tokens=450, temperature=0.1)
        except (NoModelAvailable, ServiceUnavailable) as exc:
            return None, {"status": "unavailable", "reason": exc.message}
        text = res.text.strip()
        problems = self.validate_rewrite(text, findings, question)
        if problems:
            return None, {"status": "rejected", "problems": problems[:5], "model": res.model}
        return text, {"status": "used", "model": res.model, "tokens": {"in": res.tokens_in, "out": res.tokens_out}}

    # ------------------------------------------------------------------ the main entry point
    def ask(self, p: Principal, question: str, *, domain: str | None = None, session_id: str | None = None, language: str | None = None, as_of: float | None = None, rephrase: bool = False) -> dict:
        t0 = time.perf_counter()
        question = (question or "").strip()
        if len(question) < 2:
            raise ValidationError("ask a question")
        if len(question) > 1500:
            raise ValidationError("questions are limited to 1,500 characters")
        flood = getattr(self.ins, "flood", None)
        if flood is not None:
            dup = flood.admit(p, question)
            if dup:
                return {"question_id": dup["previous_question_id"], "question": question, "domain": "general", "status": "duplicate", "confidence": 1.0, "findings": [], "sources": [], "warnings": [],
                        "answer": "You asked this a moment ago; the answer is just above. Ask it differently if it did not help."}
        qid = new_id("insq")
        at = as_of if (as_of is not None and p.can("ins.manage")) else None
        base = {"question_id": qid, "question": question}

        if is_crisis(question):
            resp = self._crisis(p, base)
            self._log(p, qid, "[sensitive question not stored]", "student_support", [], "referred", 1.0, resp["office"]["name"], [], [], t0, session_id, sensitive=True)
            return resp
        if asks_other_persons_record(question):
            resp = {**base, "domain": "general", "status": "blocked", "confidence": 1.0, "answer": ("I cannot share or look up another person's marks, results, fee balance or records. Each person can see their own in the portal, "
                                                                                                     "and the Registrar releases records to third parties only with the owner's written consent."),
                    "findings": [], "sources": [], "office": self._office(p.tenant_id, "registrar"), "warnings": [], "follow_ups": ["How do I request my own transcript?"]}
            self._log(p, qid, strip_pii(question)[0], "registrar", [], "blocked", 1.0, "Registrar", [], [], t0, session_id)
            return resp

        clean_q, removed = strip_pii(question)
        intg = getattr(self.app, "intg", None)
        if intg is not None:
            record = intg.student_records.answer_for(p, question)
            if record is not None:
                status = "answered" if record["answered"] else "partial"
                office = self._office(p.tenant_id, "registrar" if record["kind"] == "registration" else "fees" if record["kind"] == "fees" else "library")
                self._log(p, qid, clean_q or question, record["kind"] if record["kind"] != "registration" else "registration", [], status, 1.0 if record["answered"] else 0.5, office["name"], [], [{"source": "college portal"}], t0, session_id, answer=record["text"])
                return {**base, "domain": record["kind"], "status": status, "confidence": 1.0 if record["answered"] else 0.5, "answer": record["text"], "findings": [], "sources": [{"title": "College portal (your own record)"}] if record["answered"] else [],
                        "office": office, "warnings": [], "follow_ups": [], "personal_record": {"kind": record["kind"], "as_of": record.get("as_of"), "stale": record.get("stale", False)}}
        faq = getattr(self.ins, "faq", None)
        if faq is not None and not domain:
            hit = faq.match(p, clean_q or question)
            if hit:
                self._log(p, qid, clean_q or question, hit["domain"], [], "answered", hit["score"], None, [], [{"faq_id": hit["id"]}], t0, session_id, faq_id=hit["id"])
                return {**base, "domain": hit["domain"], "status": "answered", "confidence": hit["score"], "answer": hit["answer"], "findings": [], "sources": hit["sources"], "faq": {"id": hit["id"], "last_verified": hit["last_verified_at"]},
                        "office": self._office(p.tenant_id, hit["domain"]), "warnings": [], "follow_ups": FOLLOW_UPS.get(hit["domain"], [])[:3]}

        routing: Routing = self.ins.router.classify(p, question, previous_domain=self._previous_domain(p, session_id), forced=domain)
        if routing.restricted:
            spec = DOMAINS[routing.restricted]
            resp = {**base, "domain": routing.restricted, "status": "restricted", "confidence": 1.0, "routing": routing.to_dict(),
                    "answer": f"{spec['label']} help is available to {', '.join(spec['roles'])} accounts. Please contact the {spec['office']}.", "findings": [], "sources": [], "office": self._office(p.tenant_id, routing.restricted), "warnings": [], "follow_ups": []}
            self._log(p, qid, clean_q or question, routing.restricted, [], "restricted", 1.0, spec["office"], [], [], t0, session_id)
            return resp

        memory = getattr(self.ins, "memory", None)
        carried: list[str] = []
        if memory is not None and session_id:
            carried = memory.augment(routing.entities, question, memory.recall(p, session_id))
        findings, warnings, notes = [], [], []
        domains = [routing.primary] + [d for d in routing.secondary if DOMAINS[d]["roles"] is None or p.role in DOMAINS[d]["roles"]]
        if routing.primary == "course" and "assessment" not in domains and re.search(r"\b(assess|marked|marks|graded|weight)", norm(question)):
            domains.append("assessment")
        if routing.primary == "examination" and "calendar" not in domains and re.search(r"\b(when|date|dates|start|begin|period|starts|what day)\b", norm(question)):
            domains.append("calendar")
        if PERSONAL_RECORD_RX.search(question) and not routing.entities.amounts and not routing.entities.percents:
            notes.append("I do not have access to your personal records (marks, balances, attendance). Your portal shows them, and the Registrar or Finance Office can confirm. I can explain the rules and calculate with figures you give me.")
        for d in domains[:3]:
            h = self._handlers(d)
            if h:
                try:
                    findings += h(p, question, routing.entities, at)
                except NotFound as exc:
                    notes.append(exc.message)
        kb_meta = None
        needs_kb = routing.primary in ("policy", "handbook") or not [f for f in findings if f.confidence >= MIN_ANSWER_CONFIDENCE] or routing.primary in ("student_support", "ict", "library", "quality", "general", "navigation", "workflow") \
            or bool(re.search(r"\b(allowed|permitted|prohibited|rules?|policy|penalty|consequences?|must i|am i allowed|can i bring)\b", norm(question)))
        kb = getattr(self.ins, "kb", None)
        if kb is not None and needs_kb:
            kb_domain = routing.primary if routing.primary in ("policy", "handbook") else (routing.primary if DOMAINS[routing.primary]["doc_types"] else "policy")
            kfs, kb_meta = kb.findings(p, question, kb_domain)
            findings += kfs
            warnings += kb_meta.get("warnings", [])
        usable = [f for f in findings if f.confidence >= 0.35]
        usable.sort(key=lambda f: (-f.structured, -f.confidence))
        usable = self._dedupe(usable)[:14]
        top = max((f.confidence for f in usable), default=0.0)
        status = "answered" if usable and top >= MIN_ANSWER_CONFIDENCE else "partial" if usable else "abstained"
        office = self._office(p.tenant_id, routing.primary)
        if status == "abstained":
            answer = (f"I could not find this in the college's approved records or documents, so I will not guess. "
                      f"The {office['name']} can answer it" + (f" ({office['contact']})" if office.get("contact") else "") + ". " + (" ".join(notes) if notes else ""))
            answer = answer.strip()
            if kb is not None:
                try:
                    self.app.knowledge.governance.record_miss(p.tenant_id, clean_q or question)
                except Exception:  # noqa: BLE001 - the gap log is a courtesy
                    pass
        else:
            intro = " ".join(notes)
            answer = self.compose(usable, intro=intro)
            if status == "partial":
                answer += f"\n\nI am not fully certain about this. Please confirm with the {office['name']}" + (f" ({office['contact']})." if office.get("contact") else ".")
            if routing.ambiguous:
                alt = DOMAINS[routing.secondary[0]]["label"].lower()
                answer += f"\n\nYour question could also be about {alt}; tell me if you meant that."
        rephrase_info = None
        if rephrase and usable and status != "abstained":
            text, rephrase_info = self._rephrase(p, question, usable, language)
            if text:
                answer = text
        sources = self._sources(usable)
        conf = round(min(0.97, top * (0.9 if status == "partial" else 1.0)), 3) if usable else 0.0
        self._log(p, qid, clean_q or question, routing.primary, routing.secondary, status, conf, office["name"], sources, [f.to_dict() | {"text": clip(f.text, 500)} for f in usable], t0, session_id, answer=answer)
        if memory is not None and session_id and status != "abstained":
            memory.remember(p, session_id, routing.entities, routing.primary, qid)
        if flood is not None:
            flood.note_answer(p, qid, question, status)
        resp = {**base, "domain": routing.primary, "secondary_domains": routing.secondary, "status": status, "confidence": conf, "answer": answer, "findings": [f.to_dict() for f in usable], "sources": sources,
                "office": office, "warnings": warnings, "routing": routing.to_dict(), "follow_ups": FOLLOW_UPS.get(routing.primary, [])[:3], "retrieval": kb_meta.get("retrieval") if kb_meta else None}
        if carried:
            resp["carried_over"] = carried
        if removed:
            resp["privacy_note"] = "Personal identifiers (" + ", ".join(removed) + ") were removed from the stored copy of your question."
        if self._is_swahili(question) and (language or "en") != "sw":
            resp["language_note"] = "Your question looks like Kiswahili. Facts are shown in English; add language='sw' with rephrase=true for a Kiswahili wording of the verified facts."
        if rephrase_info:
            resp["rephrase"] = rephrase_info
        return resp

    # ------------------------------------------------------------------ pieces
    @staticmethod
    def _dedupe(findings: list[Finding]) -> list[Finding]:
        out, seen = [], set()
        for f in findings:
            k = norm(f.text)[:120]
            if k not in seen:
                seen.add(k)
                out.append(f)
        return out

    @staticmethod
    def _sources(findings: list[Finding]) -> list[dict]:
        out, seen = [], set()
        for f in findings:
            s = f.source
            if not s:
                continue
            k = (s.get("type"), s.get("record_id") or s.get("document_id") or s.get("key"), s.get("version"))
            if k not in seen:
                seen.add(k)
                out.append(s)
        return out

    def _crisis(self, p: Principal, base: dict) -> dict:
        desks = getattr(self.ins, "desks", None)
        text = desks.crisis_text(p) if desks else "If you are in danger or thinking of harming yourself, please contact emergency services or a trusted person now, and tell the Student Support Office."
        return {**base, "domain": "student_support", "status": "referred", "confidence": 1.0, "answer": text, "findings": [], "sources": [], "office": self._office(p.tenant_id, "student_support"), "warnings": [],
                "follow_ups": [], "urgent": True, "note": "This question was not stored."}

    def _log(self, p, qid, question, domain, secondary, status, conf, office, sources, structured, t0, session_id, *, sensitive=False, faq_id=None, answer: str | None = None):
        payload = {"findings": structured, "answer": clip(answer, 3000)} if answer is not None else structured
        self.db.insert("ins_questions", {"id": qid, "tenant_id": p.tenant_id, "user_id": p.user_id, "role": p.role, "session_id": session_id, "domain": domain, "secondary_domains": jdumps(secondary),
                                         "question": question[:1500], "normalized": norm(question)[:600], "status": status, "confidence": conf, "office": office, "sources": jdumps(sources), "structured": jdumps(payload),
                                         "faq_id": faq_id, "latency_ms": round((time.perf_counter() - t0) * 1000, 1), "sensitive": int(sensitive), "created_at": now()})
        try:
            self.app.meter.record("ins.questions", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=domain)
        except Exception:  # noqa: BLE001 - metering must never break an answer
            pass

    # ------------------------------------------------------------------ feedback and history
    def feedback(self, p: Principal, question_id: str, helpful: bool, note: str = "") -> dict:
        row = self.db.one("SELECT id, faq_id FROM ins_questions WHERE id=? AND tenant_id=? AND user_id=?", [question_id, p.tenant_id, p.user_id])
        if not row:
            raise NotFound("question not found")
        self.db.update("ins_questions", {"feedback": 1 if helpful else -1, "feedback_note": clip(strip_pii(note)[0], 400)}, "id=?", [question_id])
        if row["faq_id"] and getattr(self.ins, "faq", None):
            self.ins.faq.vote(row["faq_id"], helpful)
        return {"question_id": question_id, "recorded": True}

    def history(self, p: Principal, *, limit: int = 30, offset: int = 0) -> list[dict]:
        rows = self.db.query("SELECT id,domain,question,status,confidence,office,feedback,created_at,structured FROM ins_questions WHERE tenant_id=? AND user_id=? AND sensitive=0 ORDER BY created_at DESC LIMIT ? OFFSET ?",
                             [p.tenant_id, p.user_id, limit, offset])
        out = []
        for r in rows:
            data = jloads(r.pop("structured"), [])
            r["answer"] = data.get("answer") if isinstance(data, dict) else None
            out.append(r)
        return out

    def delete_history(self, p: Principal) -> dict:
        return {"deleted": self.db.execute("DELETE FROM ins_questions WHERE tenant_id=? AND user_id=?", [p.tenant_id, p.user_id])}

    def purge(self, tenant_id: str | None = None) -> int:
        days = int(self.app.config.get("ins.question_retention_days", tenant_id or self.app.settings.default_tenant, 180))
        return self.db.execute("DELETE FROM ins_questions WHERE created_at<?", [now() - days * 86400])
