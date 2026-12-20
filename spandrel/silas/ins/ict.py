"""INS016 ICT Support Assistant.

Three kinds of approved record drive it: *articles* (symptoms -> steps), *decision trees* (a short diagnostic dialogue ending in a fix or an escalation) and *incidents* (what is known
to be broken right now, with a workaround).  When someone reports "the portal is not working", the assistant first checks the active incidents - if it is a known outage it says so and
gives the workaround instead of sending the person through troubleshooting.

Security rules built in: the assistant never asks for, accepts or stores a password, PIN, one-time code or access token.  If one appears in a message it is redacted before anything is
stored, and the person is told to change it.  Password resets are always routed through the official self-service or the helpdesk's identity check.
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .common import Finding, as_list, choice_field, clip, fmt_date, need, norm, record_source, text_field, toks
from .records import KindSpec, Rec, RecordStore

CATEGORIES = ("wifi", "email", "portal", "lms", "password", "printing", "device", "software", "network", "lab", "account", "other")
SEVERITIES = ("minor", "major", "critical")
INCIDENT_STATES = ("investigating", "identified", "monitoring", "resolved")
CREDENTIAL_PATTERNS = [(r"(?i)\b(password|passcode|pass word|pin|otp|one[- ]time (?:code|password)|verification code|token|api[- ]?key|secret)\s*(?:is|:|=|was)?\s*[\"']?([^\s\"',;]{4,})", "password or code"),
                       (r"\b\d{6}\b(?=\s*(?:is|as)?\s*(?:my )?(?:otp|code))", "one-time code"), (r"(?i)\bbearer\s+[a-z0-9\-_.=]{20,}", "access token"), (r"\b[A-Za-z0-9_\-]{32,}\b", "long secret-like string")]
SYMPTOM_CATEGORY = {"wifi": r"\b(wi-?fi|wireless|hotspot|ssid|no internet|slow internet)\b", "email": r"\b(e-?mail|outlook|inbox|mailbox|student mail)\b", "portal": r"\b(portal|student portal|timetable page|results page)\b",
                    "lms": r"\b(lms|moodle|e-?learning|online class|course page|assignment upload)\b", "password": r"\b(password|locked out|reset|forgot|login|log in|sign in|cannot sign)\b",
                    "printing": r"\b(print|printer|photocopy|scan)\b", "device": r"\b(laptop|computer|pc|keyboard|screen|battery|projector)\b", "software": r"\b(install|software|licen[cs]e|office 365|antivirus|update)\b",
                    "network": r"\b(network|vpn|lan|ethernet|proxy|firewall)\b", "lab": r"\b(computer lab|lab booking|lab pc)\b"}


def redact_credentials(text: str) -> tuple[str, list[str]]:
    found = []
    for rx, label in CREDENTIAL_PATTERNS:
        def sub(m, label=label):
            found.append(label)
            return (m.group(1) + " [redacted]") if m.lastindex and m.lastindex >= 1 and label == "password or code" else "[redacted]"
        text = re.sub(rx, sub, text)
    return text, sorted(set(found))


def validate_article(d: dict) -> dict:
    out = {"title": text_field(d, "title", max_len=200), "category": choice_field(d, "category", CATEGORIES), "symptoms": [clip(x, 200) for x in as_list(d.get("symptoms"), "symptoms")],
           "steps": [clip(x, 500) for x in as_list(d.get("steps"), "steps")], "platforms": [x.lower() for x in as_list(d.get("platforms"), "platforms")], "escalate_to": text_field(d, "escalate_to", max_len=120, required=False),
           "escalate_when": "; ".join(as_list(d["escalate_when"], "escalate_when")) if isinstance(d.get("escalate_when"), list) else text_field(d, "escalate_when", max_len=300, required=False), "severity": choice_field(d, "severity", SEVERITIES, default="minor")}
    need(out["symptoms"], "an article needs at least one symptom")
    need(out["steps"], "an article needs steps")
    return out


def validate_tree(d: dict) -> dict:
    nodes, start = d.get("nodes"), d.get("start")
    need(isinstance(nodes, dict) and nodes, "a tree needs 'nodes'")
    need(start in nodes, "'start' must name a node")
    clean = {}
    for k, n in nodes.items():
        need(isinstance(n, dict), f"node '{k}' must be an object")
        if "solution" in n:
            clean[k] = {"solution": clip(n["solution"], 1200), "escalate": bool(n.get("escalate", False)), "office": clip(n.get("office", ""), 120)}
        else:
            opts = n.get("options")
            need(isinstance(opts, list) and 2 <= len(opts) <= 8 and n.get("question"), f"node '{k}' needs a question and 2 to 8 options")
            clean[k] = {"question": clip(n["question"], 300), "options": []}
            for o in opts:
                need(isinstance(o, dict) and o.get("label") and o.get("next") in nodes, f"node '{k}': every option needs a label and an existing 'next' node")
                clean[k]["options"].append({"label": clip(o["label"], 120), "next": o["next"]})
    state: dict[str, int] = {}

    def dfs(k: str):
        need(state.get(k) != 1, f"the tree loops back at node '{k}'")
        if state.get(k) == 2:
            return
        state[k] = 1
        for o in clean[k].get("options", []):
            dfs(o["next"])
        state[k] = 2
    dfs(start)
    unreachable = sorted(set(clean) - set(state))
    need(not unreachable, f"nodes {unreachable} cannot be reached from the start")
    return {"title": text_field(d, "title", max_len=200), "category": choice_field(d, "category", CATEGORIES), "triggers": [clip(x, 120) for x in as_list(d.get("triggers"), "triggers")], "start": start, "nodes": clean}


def validate_incident(d: dict) -> dict:
    out = {"title": text_field(d, "title", max_len=200), "status": choice_field(d, "status", INCIDENT_STATES), "severity": choice_field(d, "severity", SEVERITIES, default="major"),
           "affected": [x.lower() for x in as_list(d.get("affected"), "affected")], "workaround": text_field(d, "workaround", max_len=800, required=False), "eta": text_field(d, "eta", max_len=100, required=False),
           "updates": [clip(x, 300) for x in as_list(d.get("updates"), "updates")], "started": text_field(d, "started", max_len=40, required=False)}
    need(out["affected"], "list the affected services (for example 'portal', 'wifi')")
    return out


class IctService:
    def __init__(self, app, store: RecordStore, desk):
        self.app, self.store, self.desk = app, store, desk
        store.register_kind(KindSpec("ict_article", "ICT knowledge article", validate_article, search_fields=("symptoms", "steps", "category", "platforms"),
                                     description="Symptoms and the steps that fix them.", example={"title": "Cannot connect to campus Wi-Fi", "category": "wifi", "symptoms": ["wifi not connecting", "no internet on campus"], "steps": ["Forget the network and reconnect", "Sign in with your student e-mail"]}))
        store.register_kind(KindSpec("ict_tree", "ICT decision tree", validate_tree, search_fields=("title", "triggers"), description="A short diagnostic dialogue that ends in a fix or an escalation.",
                                     example={"title": "No internet", "category": "network", "start": "a", "nodes": {"a": {"question": "Do other devices connect?", "options": [{"label": "Yes", "next": "b"}, {"label": "No", "next": "c"}]}, "b": {"solution": "Restart your device's Wi-Fi."}, "c": {"solution": "Report the outage.", "escalate": True}}}))
        store.register_kind(KindSpec("ict_incident", "ICT incident", validate_incident, search_fields=("title", "affected", "workaround", "updates"), write_permission="ins.desk",
                                     description="A known outage or degradation with a workaround and an estimate.", example={"title": "Student portal slow", "status": "investigating", "affected": ["portal"], "workaround": "Use the mobile site"}))

    # ------------------------------------------------------------------ incidents
    def active_incidents(self, tenant_id: str, text: str | None = None) -> list[Rec]:
        recs = [r for r in self.store.live(tenant_id, "ict_incident") if r.data["status"] != "resolved"]
        if not text:
            return recs
        qt, n = set(toks(text)), norm(text)
        return [r for r in recs if any(a in n or set(toks(a)) <= qt for a in r.data["affected"])]

    def status_page(self, p: Principal) -> dict:
        inc = self.active_incidents(p.tenant_id)
        return {"all_systems_normal": not inc, "incidents": [{"key": r.key, "title": r.title, "status": r.data["status"], "severity": r.data["severity"], "affected": r.data["affected"], "workaround": r.data["workaround"] or None,
                                                               "eta": r.data["eta"] or None, "latest_update": (r.data["updates"] or [None])[-1]} for r in inc]}

    # ------------------------------------------------------------------ diagnosis
    @staticmethod
    def category_of(text: str) -> str:
        n = norm(text)
        for c, rx in SYMPTOM_CATEGORY.items():
            if re.search(rx, n):
                return c
        return "other"

    def diagnose(self, p: Principal, text: str, limit: int = 3) -> dict:
        clean, found = redact_credentials(text)
        qt = set(toks(clean))
        need(qt, "describe the problem")
        scored = []
        cat = self.category_of(clean)
        for r in self.store.live(p.tenant_id, "ict_article"):
            d = r.data
            sym = max((len(qt & set(toks(s))) / max(1, len(set(toks(s)))) for s in d["symptoms"]), default=0.0)
            title = len(qt & set(toks(r.title))) / len(qt)
            s = 0.6 * sym + 0.25 * title + (0.15 if d["category"] == cat else 0.0)
            if s >= 0.3:
                scored.append((s, r))
        scored.sort(key=lambda x: -x[0])
        return {"category": cat, "incidents": [r.key for r in self.active_incidents(p.tenant_id, clean)], "articles": [{"key": r.key, "title": r.title, "score": round(s, 3), "steps": r.data["steps"], "escalate_to": r.data["escalate_to"] or None,
                                                                                                                        "escalate_when": r.data["escalate_when"] or None, "version": r.version} for s, r in scored[:limit]],
                "credentials_detected": found, "security_note": ("A password or code appeared in your message and was removed. Never share these with anyone, including this assistant; change it now if it is real." if found else None)}

    def tree_step(self, p: Principal, key: str, answers: list[int] | None = None) -> dict:
        rec = self.store.live_one(p.tenant_id, "ict_tree", key)
        if rec is None:
            hits = self.store.find(p.tenant_id, "ict_tree", key, limit=1, min_score=0.5)
            if not hits:
                raise NotFound("no such diagnostic tree")
            rec = hits[0][0]
        d, node_key, trail = rec.data, rec.data["start"], []
        for a in as_list(answers, "answers", item_type=int, max_items=30):
            node = d["nodes"][node_key]
            need("options" in node, "the tree already reached a solution; there are no more answers to give")
            need(0 <= a < len(node["options"]), f"answer {a} is not an option of '{node['question']}'")
            trail.append({"question": node["question"], "answer": node["options"][a]["label"]})
            node_key = node["options"][a]["next"]
        node = d["nodes"][node_key]
        if "solution" in node:
            return {"tree": rec.key, "title": rec.title, "done": True, "solution": node["solution"], "escalate": node["escalate"], "office": node["office"] or None, "trail": trail,
                    "next": "Open a request with the details above if this does not fix it." if node["escalate"] else None}
        return {"tree": rec.key, "title": rec.title, "done": False, "question": node["question"], "options": [{"index": i, "label": o["label"]} for i, o in enumerate(node["options"])], "trail": trail}

    def create_ticket(self, p: Principal, subject: str, body: str, *, category: str | None = None, severity: str | None = None) -> dict:
        subject2, f1 = redact_credentials(subject)
        body2, f2 = redact_credentials(body)
        cat = category or self.category_of(subject + " " + body)
        priority = {"critical": "urgent", "major": "high", "minor": None}.get(severity or "minor")
        req = self.desk.create(p, "ict", subject2, body2, category=cat, priority=priority, data={"credentials_removed": sorted(set(f1 + f2))})
        if f1 or f2:
            req["security_note"] = "A password or code in your message was removed before saving. Do not share these; change it if it is real."
        known = self.active_incidents(p.tenant_id, subject + " " + body)
        if known:
            req["related_incidents"] = [r.title for r in known]
        return req

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        for r in self.active_incidents(p.tenant_id, question)[:2]:
            d = r.data
            txt = f"Known issue: {r.title} ({d['status']}, {d['severity']})." + (f" Workaround: {d['workaround']}." if d["workaround"] else "") + (f" Expected fix: {d['eta']}." if d["eta"] else "")
            out.append(Finding("ict", "incident", txt, {"status": d["status"]}, record_source(r), confidence=0.9))
        if re.search(r"\b(password|forgot|reset|locked out)\b", n):
            out += self.desk.findings_for(p, question, "ict")
            out.append(Finding("ict", "security", "For your safety, never type your password into a chat or send it by e-mail. Passwords are reset only through the self-service page or at the ICT Helpdesk after an identity check.", {}, None, confidence=0.8))
            return out
        dx = self.diagnose(p, question) if toks(question) else {"articles": []}
        for a in dx["articles"][:2]:
            out.append(Finding("ict", "article", f"{a['title']}: " + " ".join(f"{i}. {s}" for i, s in enumerate(a["steps"], 1)) + (f" If {a['escalate_when']}, contact {a['escalate_to'] or 'the ICT Helpdesk'}." if a["escalate_when"] else ""), {"article": a["key"]},
                               {"type": "record", "kind": "ict_article", "key": a["key"], "version": a["version"], "title": a["title"]}, confidence=min(0.95, 0.45 + a["score"] / 1.5)))
        if not dx["articles"]:
            out += self.desk.findings_for(p, question, "ict")
        return out
