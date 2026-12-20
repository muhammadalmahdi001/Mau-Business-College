"""INS022 Announcement Explanation Assistant.

Official notices are written for administrators, not for the people who must act on them.  This service

* extracts the facts that matter from a notice - who it affects, what must be done, by when, where, how much, whom to contact, the reference number - using patterns, not a model, so
  every extracted item can be traced to the words of the notice;
* explains the notice in plain language, flags the institutional terms it uses with their meaning from the approved glossary, and says whether it applies to *this* person's role,
  programme and level;
* runs the announcement registry: staff draft, a registrar approves and schedules, students see only announcements addressed to them that are in force, and the sender can see who has read
  and acknowledged;
* turns the dates in a notice into calendar events (iCalendar).

Notice text is untrusted input: markup is stripped, nothing in it is executed, and instructions inside a notice never change how the assistant behaves.
"""
from __future__ import annotations

import datetime as dt
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .calendar import ics_escape, ics_fold
from .common import DAY_S, Finding, as_list, clip, day_start, find_dates_pos, fmt_date, need, norm, parse_date, sentences, text_field, to_date, toks
from .records import KindSpec, RecordStore

DEADLINE_RX = re.compile(r"(?i)\b(?:deadline|due(?: on| by)?|not later than|no later than|before|by|until|on or before|closes?(?: on)?|last day)\b")
ACTION_RX = re.compile(r"(?i)\b(must|should|are required to|is required to|required to|shall|need to|kindly|please|are advised to|are expected to|submit|pay|report|bring|collect|register|apply|attend|complete|return|clear)\b")
TIME_RX = re.compile(r"(?i)\b(?:at|from|between)?\s*(\d{1,2})(?::|\.)(\d{2})\s*(am|pm|hrs|hours)?\b|\b(\d{1,2})\s*(am|pm)\b")
PLACE_RX = re.compile(r"(?i)\b(?:venue|location|at the|in the|at)\s*:?\s*((?:[A-Z][\w'&-]*\s*){1,5}(?:Hall|Block|Office|Library|Lab(?:oratory)?|Room|Centre|Center|Auditorium|Campus|Building|Gate|Ground|Theatre|Cafeteria|Chapel))")
AMOUNT_RX = re.compile(r"(?i)\b(?:ksh?s?\.?|kes)\s*([\d][\d,]*(?:\.\d+)?)")
REF_RX = re.compile(r"(?i)\b(?:ref(?:erence)?\.?\s*(?:no\.?)?\s*:?\s*)([A-Z0-9][A-Z0-9/\-.]{4,30})")
EMAIL_RX = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
PHONE_RX = re.compile(r"(?:\+?254|0)[17]\d{8}\b")
AUDIENCE_RX = [(r"(?i)\ball (?:students|learners)\b", "all students"), (r"(?i)\bfirst[- ]year\b", "first-year students"), (r"(?i)\bsecond[- ]year\b", "second-year students"), (r"(?i)\bfinal[- ]year\b", "final-year students"),
               (r"(?i)\b(?:all )?(?:trainers|lecturers|teaching staff)\b", "trainers"), (r"(?i)\b(?:all )?(?:staff|employees)\b", "staff"), (r"(?i)\bparents?(?: and guardians?)?\b", "parents and guardians"),
               (r"(?i)\bdiploma students\b", "diploma students"), (r"(?i)\bcertificate students\b", "certificate students"), (r"(?i)\bnew students\b", "new students"), (r"(?i)\bgraduands?\b", "graduands")]
CONSEQUENCE_RX = re.compile(r"(?i)\b(penalt(?:y|ies)|late fee|will not be (?:allowed|accepted|considered)|barred|forfeit|disqualif|suspended|deregistered|fined?)\b")
SW_LABELS = {"what": "Kinachotokea", "who": "Inamhusu nani", "do": "Unachotakiwa kufanya", "when": "Lini", "where": "Wapi", "cost": "Gharama", "contact": "Wasiliana na", "terms": "Maneno muhimu", "applies": "Je, inakuhusu?"}
EN_LABELS = {"what": "What is happening", "who": "Who it affects", "do": "What you need to do", "when": "By when", "where": "Where", "cost": "Cost", "contact": "Contact", "terms": "Key terms", "applies": "Does it apply to you?"}
STATUSES = ("draft", "scheduled", "published", "expired", "withdrawn")


def clean_text(text: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", text or "")
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
    return re.sub(r"[ \t]+", " ", text).strip()


def validate_glossary(d: dict) -> dict:
    return {"term": text_field(d, "term", max_len=80), "meaning": text_field(d, "meaning", max_len=500), "aliases": [a.strip().lower() for a in as_list(d.get("aliases"), "aliases")]}


class AnnouncementService:
    def __init__(self, app, store: RecordStore, calendar, registration):
        self.app, self.store, self.calendar, self.registration, self.db = app, store, calendar, registration, app.db
        store.register_kind(KindSpec("glossary", "Institutional term", validate_glossary, search_fields=("term", "meaning", "aliases"), description="A term used in college notices and what it means in plain words.",
                                     example={"term": "Supplementary examination", "meaning": "A second chance to sit an examination you narrowly failed.", "aliases": ["supp", "supps"]}))

    # ------------------------------------------------------------------ extraction
    def extract(self, text: str) -> dict:
        text = clean_text(text)
        need(len(text) >= 20, "the notice is too short to read")
        need(len(text) <= 20000, "notices are limited to 20,000 characters")
        sents = sentences(text)
        spans, pos = [], 0
        for sent in sents:
            i = text.find(sent[:40], pos)
            i = pos if i < 0 else i
            spans.append((i, i + len(sent), sent))
            pos = i + len(sent)
        dates = []
        for off, ts, raw in find_dates_pos(text):
            ctx = next((s for a, b, s in spans if a <= off < b), "")
            before = ctx[: max(0, ctx.find(raw))] + raw if raw in ctx else ctx
            starts = re.search(r"(?i)\b(starts?|begins?|commenc\w+|opens?|from)\b[^.]*$", before[: len(before) - len(raw)])
            kind = "deadline" if DEADLINE_RX.search(before[-60:]) and not starts else "start" if starts else "date"
            dates.append({"date": to_date(ts).isoformat(), "text": raw, "kind": kind, "context": clip(ctx, 200), "ts": ts})
        times = sorted({self._time(m) for m in TIME_RX.finditer(text) if self._time(m)})
        actions = [clip(s, 240) for s in sents if ACTION_RX.search(s)][:8]
        audience = [label for rx, label in AUDIENCE_RX if re.search(rx, text)]
        amounts = [m.group(0).strip() for m in AMOUNT_RX.finditer(text)]
        places = sorted({m.group(1).strip() for m in PLACE_RX.finditer(text)})
        refs = sorted({m.group(1).rstrip(".") for m in REF_RX.finditer(text)})
        deadline = next((d for d in sorted(dates, key=lambda d: d["ts"]) if d["kind"] == "deadline"), None)
        return {"summary": clip(sents[0], 240) if sents else "", "dates": dates, "deadline": deadline, "times": times, "places": places, "amounts": amounts, "audience": audience, "actions": actions,
                "consequences": [clip(s, 200) for s in sents if CONSEQUENCE_RX.search(s)][:3], "contacts": sorted(set(EMAIL_RX.findall(text)) | set(PHONE_RX.findall(text))), "reference": refs[:2], "length": len(text)}

    @staticmethod
    def _time(m) -> str | None:
        if m.group(1) is not None:
            h, mi, suf = int(m.group(1)), int(m.group(2)), (m.group(3) or "").lower()
        else:
            h, mi, suf = int(m.group(4)), 0, (m.group(5) or "").lower()
        if suf == "pm" and h < 12:
            h += 12
        if suf == "am" and h == 12:
            h = 0
        return f"{h:02d}:{mi:02d}" if 0 <= h <= 23 and 0 <= mi <= 59 and (suf or m.group(2) in ("00", "15", "30", "45")) else None

    def glossary_terms(self, tenant_id: str, text: str) -> list[dict]:
        n, out = norm(text), []
        for r in self.store.live(tenant_id, "glossary"):
            names = [norm(r.data["term"])] + r.data["aliases"]
            if any(re.search(rf"(?<![a-z0-9]){re.escape(x)}(?![a-z0-9])", n) for x in names if x):
                out.append({"term": r.data["term"], "meaning": r.data["meaning"]})
        return out

    def applies_to(self, p: Principal, info: dict, audience: dict | None = None) -> dict:
        prof = self.registration.profile(p)
        reasons, applies = [], None
        aud = audience or {}
        if aud.get("roles") and p.role not in aud["roles"]:
            return {"applies": False, "reasons": [f"it is addressed to {', '.join(aud['roles'])}"]}
        if aud.get("programmes"):
            if prof.get("programme"):
                applies = prof["programme"] in aud["programmes"]
                reasons.append(f"addressed to programme(s) {', '.join(aud['programmes'])}; yours is {prof['programme']}")
            else:
                reasons.append(f"addressed to programme(s) {', '.join(aud['programmes'])}; save your programme in your profile to check")
        labels = info.get("audience", [])
        if labels and not aud.get("programmes"):
            n = " ".join(labels)
            if p.role == "student" and re.search(r"trainers|staff|parents", n) and not re.search(r"student|graduand", n):
                applies, reasons = False, ["the notice is addressed to " + ", ".join(labels)]
            elif p.role in ("trainer", "staff", "registrar", "admin") and re.search(r"student|graduand|parent", n) and not re.search(r"trainer|staff", n):
                applies, reasons = False, ["the notice is addressed to " + ", ".join(labels)]
            elif "all students" in labels or "staff" in labels or "trainers" in labels:
                applies, reasons = True, ["addressed to " + ", ".join(labels)]
        return {"applies": applies, "reasons": reasons or ["the notice does not say who it is for; assume it applies unless the sender says otherwise"]}

    def explain(self, p: Principal, text: str, *, audience: dict | None = None, language: str = "en") -> dict:
        info = self.extract(text)
        labels = SW_LABELS if language == "sw" else EN_LABELS
        steps = [a for a in info["actions"]]
        out = {"language": language, "labels": labels, "what": info["summary"], "who": info["audience"] or None, "do": steps, "when": ({"date": fmt_date(info["deadline"]["ts"]), "text": info["deadline"]["text"]} if info["deadline"] else None),
               "all_dates": [{"date": fmt_date(d["ts"]), "kind": d["kind"]} for d in info["dates"][:6]], "times": info["times"], "where": info["places"] or None, "cost": info["amounts"] or None, "contact": info["contacts"] or None,
               "reference": info["reference"] or None, "consequences": info["consequences"], "terms": self.glossary_terms(p.tenant_id, text), "applies": self.applies_to(p, info, audience)}
        if info["deadline"]:
            days = round((info["deadline"]["ts"] - day_start(now())) / DAY_S)
            out["days_left"] = days
            out["urgency"] = "past" if days < 0 else "today" if days == 0 else "urgent" if days <= 3 else "soon" if days <= 7 else "upcoming"
        if language == "sw":
            out["language_note"] = "Only the headings are in Kiswahili. The facts quote the notice exactly so no number or date can be changed by translation."
        plain = []
        plain.append(f"{labels['what']}: {out['what']}")
        if out["who"]:
            plain.append(f"{labels['who']}: {', '.join(out['who'])}.")
        if out["when"]:
            plain.append(f"{labels['when']}: {out['when']['date']}" + (f" ({'imepita' if language == 'sw' else 'already passed'})" if out.get("urgency") == "past" else "") + ".")
        if out["do"]:
            plain.append(f"{labels['do']}: " + " ".join(f"{i}. {s}" for i, s in enumerate(out["do"][:5], 1)))
        if out["where"]:
            plain.append(f"{labels['where']}: {', '.join(out['where'])}.")
        if out["cost"]:
            plain.append(f"{labels['cost']}: {', '.join(out['cost'])}.")
        if out["contact"]:
            plain.append(f"{labels['contact']}: {', '.join(out['contact'])}.")
        out["plain"] = "\n".join(plain)
        return out

    def ics(self, text: str, *, title: str = "College notice") -> str:
        info = self.extract(text)
        stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SILAS//Notice//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"]
        for i, d in enumerate(info["dates"]):
            nm = {"deadline": "Deadline", "start": "Starts", "date": "Date"}[d["kind"]]
            day = to_date(d["ts"])
            lines += ["BEGIN:VEVENT", f"UID:notice-{abs(hash((title, d['date'], i))) % 10**10}@silas.local", f"DTSTAMP:{stamp}", f"SUMMARY:{ics_escape(title + ' - ' + nm)}", f"DESCRIPTION:{ics_escape(d['context'])}",
                      f"DTSTART;VALUE=DATE:{day.strftime('%Y%m%d')}", f"DTEND;VALUE=DATE:{(day + dt.timedelta(days=1)).strftime('%Y%m%d')}", "END:VEVENT"]
        need(len(lines) > 5, "no dates were found in the notice")
        lines.append("END:VCALENDAR")
        return "\r\n".join(p for l in lines for p in ics_fold(l)) + "\r\n"

    # ------------------------------------------------------------------ registry
    def create(self, p: Principal, title: str, body: str, *, audience: dict | None = None, publish_at: float | None = None, expires_at: float | None = None, language: str = "en") -> dict:
        p.require("ins.manage")
        title, body = clip(clean_text(text_field({"t": title}, "t", max_len=200)), 200), clean_text(text_field({"b": body}, "b", max_len=20000))
        aud = {"roles": [r for r in (audience or {}).get("roles", []) if r in ("student", "trainer", "staff", "registrar", "admin")], "programmes": [str(x) for x in (audience or {}).get("programmes", [])][:20],
               "levels": [str(x).lower() for x in (audience or {}).get("levels", [])][:10]}
        need(publish_at is None or expires_at is None or expires_at > publish_at, "the expiry is before the publication time")
        parsed = self.extract(body)
        for d in parsed["dates"]:
            d.pop("ts", None)
        if parsed["deadline"]:
            parsed["deadline"] = {k: v for k, v in parsed["deadline"].items() if k != "ts"}
        aid, ts = new_id("insa"), now()
        self.db.insert("ins_announcements", {"id": aid, "tenant_id": p.tenant_id, "title": title, "body": body, "audience": jdumps(aud), "parsed": jdumps(parsed), "status": "draft", "publish_at": publish_at, "expires_at": expires_at,
                                              "language": language, "created_by": p.user_id, "created_at": ts, "updated_at": ts})
        self.app.audit.record("ins.announcement_create", actor=p.user_id, tenant_id=p.tenant_id, target=aid)
        return self.get(p, aid)

    def _row(self, p: Principal, aid: str) -> dict:
        r = self.db.one("SELECT * FROM ins_announcements WHERE id=? AND tenant_id=?", [aid, p.tenant_id])
        if not r:
            raise NotFound("announcement not found")
        return r

    def _visible(self, p: Principal, r: dict) -> bool:
        if p.can("ins.manage"):
            return True
        if r["status"] != "published":
            return False
        t = now()
        if r["publish_at"] and r["publish_at"] > t or r["expires_at"] and r["expires_at"] < t:
            return False
        aud = jloads(r["audience"], {})
        if aud.get("roles") and p.role not in aud["roles"]:
            return False
        if aud.get("programmes"):
            prof = self.registration.profile(p)
            if prof.get("programme") and prof["programme"] not in aud["programmes"]:
                return False
        return True

    def _public(self, p: Principal, r: dict, *, explain: bool = False) -> dict:
        out = {"id": r["id"], "title": r["title"], "body": r["body"], "audience": jloads(r["audience"], {}), "status": r["status"], "publish_at": r["publish_at"], "expires_at": r["expires_at"], "language": r["language"], "created_at": r["created_at"]}
        rd = self.db.one("SELECT read_at, acknowledged_at FROM ins_announcement_reads WHERE announcement_id=? AND user_id=?", [r["id"], p.user_id])
        out["read"], out["acknowledged"] = bool(rd), bool(rd and rd["acknowledged_at"])
        if explain:
            out["explanation"] = self.explain(p, r["body"], audience=out["audience"])
        return out

    def get(self, p: Principal, aid: str, *, explain: bool = False) -> dict:
        r = self._row(p, aid)
        if not self._visible(p, r):
            raise NotFound("announcement not found")
        return self._public(p, r, explain=explain)

    def approve(self, p: Principal, aid: str, *, publish_now: bool = True) -> dict:
        p.require("ins.approve")
        r = self._row(p, aid)
        if r["status"] not in ("draft", "scheduled"):
            raise Conflict(f"only draft or scheduled announcements can be approved (this one is {r['status']})")
        if r["created_by"] == p.user_id and not (p.role == "admin" and self.app.config.get("ins.allow_self_approval", p.tenant_id, False)):
            raise Forbidden("the author of an announcement cannot approve it", detail={"separation_of_duties": True})
        status = "published" if publish_now and not (r["publish_at"] and r["publish_at"] > now()) else "scheduled"
        self.db.update("ins_announcements", {"status": status, "approved_by": p.user_id, "updated_at": now()}, "id=?", [aid])
        self.app.audit.record("ins.announcement_approve", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"status": status})
        if status == "published":
            self.app.events.publish("ins.announcement.published", {"id": aid, "title": r["title"]}, tenant_id=p.tenant_id)
        return self.get(p, aid)

    def pending(self, p: Principal) -> list[dict]:
        """Drafts and scheduled notices waiting for approval.  Approvers see everyone's; other managers see only their own."""
        p.require("ins.manage")
        rows = self.db.query("SELECT * FROM ins_announcements WHERE tenant_id=? AND status IN ('draft','scheduled') ORDER BY created_at DESC LIMIT 100", [p.tenant_id])
        can_all = p.can("ins.approve")
        return [{"id": r["id"], "title": r["title"], "preview": clip(r["body"], 160), "audience": jloads(r["audience"], {}), "status": r["status"], "publish_at": r["publish_at"], "created_at": r["created_at"],
                 "own": r["created_by"] == p.user_id} for r in rows if can_all or r["created_by"] == p.user_id]

    def withdraw(self, p: Principal, aid: str, reason: str = "") -> dict:
        p.require("ins.approve")
        self._row(p, aid)
        self.db.update("ins_announcements", {"status": "withdrawn", "updated_at": now()}, "id=?", [aid])
        self.app.audit.record("ins.announcement_withdraw", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"reason": clip(reason, 200)})
        return {"id": aid, "status": "withdrawn"}

    def inbox(self, p: Principal, *, unread_only: bool = False, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT * FROM ins_announcements WHERE tenant_id=? AND status='published' ORDER BY COALESCE(publish_at, created_at) DESC LIMIT 200", [p.tenant_id])
        out = [self._public(p, r) for r in rows if self._visible(p, r)]
        if unread_only:
            out = [o for o in out if not o["read"]]
        return [{k: v for k, v in o.items() if k != "body"} | {"preview": clip(o["body"], 160)} for o in out[:limit]]

    def mark_read(self, p: Principal, aid: str, *, acknowledge: bool = False) -> dict:
        r = self._row(p, aid)
        if not self._visible(p, r):
            raise NotFound("announcement not found")
        ts = now()
        cur = self.db.one("SELECT * FROM ins_announcement_reads WHERE announcement_id=? AND user_id=?", [aid, p.user_id])
        if cur is None:
            self.db.insert("ins_announcement_reads", {"announcement_id": aid, "user_id": p.user_id, "tenant_id": p.tenant_id, "read_at": ts, "acknowledged_at": ts if acknowledge else None})
        elif acknowledge and not cur["acknowledged_at"]:
            self.db.update("ins_announcement_reads", {"acknowledged_at": ts}, "announcement_id=? AND user_id=?", [aid, p.user_id])
        return {"id": aid, "read": True, "acknowledged": acknowledge or bool(cur and cur["acknowledged_at"])}

    def readership(self, p: Principal, aid: str) -> dict:
        p.require("ins.manage")
        r = self._row(p, aid)
        reads = self.db.scalar("SELECT COUNT(*) FROM ins_announcement_reads WHERE announcement_id=?", [aid], default=0)
        acks = self.db.scalar("SELECT COUNT(*) FROM ins_announcement_reads WHERE announcement_id=? AND acknowledged_at IS NOT NULL", [aid], default=0)
        aud = jloads(r["audience"], {})
        roles = aud.get("roles") or ["student", "trainer", "staff", "registrar", "admin"]
        total = self.db.scalar(f"SELECT COUNT(*) FROM users WHERE tenant_id=? AND role IN ({','.join('?' * len(roles))}) AND status='active'", [p.tenant_id] + roles, default=0)
        k = int(self.app.config.get("ins.min_group_size", p.tenant_id, 5))
        return {"id": aid, "read": reads, "acknowledged": acks, "audience_size": total, "read_rate": round(reads / total, 3) if total else None, "ack_rate": round(acks / total, 3) if total else None,
                "note": None if reads >= k else f"fewer than {k} readers; shown as counts only"}

    def expire_scan(self, tenant_id: str | None = None) -> dict:
        t = now()
        pub = self.db.execute("UPDATE ins_announcements SET status='published', updated_at=? WHERE status='scheduled' AND publish_at<=?" + (" AND tenant_id=?" if tenant_id else ""), [t, t] + ([tenant_id] if tenant_id else []))
        exp = self.db.execute("UPDATE ins_announcements SET status='expired', updated_at=? WHERE status='published' AND expires_at IS NOT NULL AND expires_at<?" + (" AND tenant_id=?" if tenant_id else ""), [t, t] + ([tenant_id] if tenant_id else []))
        return {"published": pub, "expired": exp}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        out = []
        qt = set(toks(question)) - {"announcement", "notice", "circular", "latest", "news", "explain", "what", "does", "this"}
        rows = self.db.query("SELECT * FROM ins_announcements WHERE tenant_id=? AND status='published' ORDER BY COALESCE(publish_at, created_at) DESC LIMIT 100", [p.tenant_id])
        scored = []
        for r in rows:
            if not self._visible(p, r):
                continue
            s = (len(qt & set(toks(r["title"] + " " + r["body"]))) / len(qt)) if qt else 0.2
            if s >= 0.3:
                scored.append((s, r))
        scored.sort(key=lambda x: (-x[0], -x[1]["created_at"]))
        for s, r in scored[:2]:
            ex = self.explain(p, r["body"], audience=jloads(r["audience"], {}))
            txt = f"{r['title']}: {ex['what']}" + (f" Deadline: {ex['when']['date']}." if ex["when"] else "") + (f" You need to: {ex['do'][0]}" if ex["do"] else "")
            out.append(Finding("announcement", "notice", txt, {"id": r["id"]}, {"type": "record", "kind": "announcement", "key": r["id"], "version": None, "title": r["title"]}, confidence=min(0.9, 0.4 + s / 1.5)))
        return out
