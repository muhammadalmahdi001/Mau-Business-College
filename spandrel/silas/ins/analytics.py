"""INS020 Institutional Knowledge Analytics.

What are people asking, what can the platform not answer, and which documents and records does it lean on?  All figures come from the question log (``ins_questions``), the service-desk
requests and the knowledge base.  Rules for privacy:

* the log stores the question with personal identifiers removed; crisis questions are never stored as text;
* only the ``ins.analytics`` roles see anything here, and individual questions appear only inside a *cluster* of similar questions (never a single person's question as such);
* breakdowns by role hide any group smaller than ``ins.min_group_size`` (default 5), so a small group cannot be identified.
"""
from __future__ import annotations

import math
import statistics
import time
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads
from ..errors import ValidationError
from .common import DAY_S, DOMAINS, clip, day_start, fmt_date, jaccard, need, to_date, tokset

KIND_FOR_DOMAIN = {"calendar": "calendar_event", "programme": "programme", "course": "course", "admission": "admission_requirement", "registration": "registration_rule", "examination": "exam_rule", "assessment": "assessment_scheme",
                   "fees": "fee_item", "student_support": "playbook", "trainer_support": "playbook", "registrar": "service", "library": "library_resource", "ict": "ict_article", "quality": "qa_standard", "navigation": "service"}


def percentile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    v = sorted(values)
    k = (len(v) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return round(v[lo] + (v[hi] - v[lo]) * (k - lo), 1)


def cluster(items: list[dict], threshold: float = 0.5, key: str = "tokens") -> list[list[dict]]:
    """Single-linkage greedy clustering by token overlap (Jaccard): an item joins the group holding its most similar member, if that similarity reaches the threshold."""
    groups: list[list[dict]] = []
    for it in items:
        best, best_s = None, 0.0
        for g in groups:
            s = max(jaccard(it[key], m[key]) for m in g)
            if s > best_s:
                best, best_s = g, s
        if best is not None and best_s >= threshold:
            best.append(it)
        else:
            groups.append([it])
    return groups


class KnowledgeAnalytics:
    def __init__(self, app, store):
        self.app, self.store, self.db = app, store, app.db

    def _min_group(self, tenant_id: str) -> int:
        return int(self.app.config.get("ins.min_group_size", tenant_id, 5))

    def _rows(self, p: Principal, days: int, domain: str | None = None, *, with_text: bool = False) -> list[dict]:
        need(1 <= days <= 730, "days must be between 1 and 730")
        cols = "id,domain,role,status,confidence,office,sources,feedback,latency_ms,faq_id,sensitive,created_at,user_id" + (",question,normalized,structured" if with_text else "")
        sql, prm = f"SELECT {cols} FROM ins_questions WHERE tenant_id=? AND created_at>=?", [p.tenant_id, now() - days * DAY_S]
        if domain:
            sql += " AND domain=?"
            prm.append(domain)
        return self.db.query(sql, prm)

    def overview(self, p: Principal, days: int = 30, domain: str | None = None) -> dict:
        p.require("ins.analytics")
        rows = self._rows(p, days, domain)
        total = len(rows)
        if not total:
            return {"window_days": days, "questions": 0, "message": "no questions in this period"}
        by_status = Counter(r["status"] for r in rows)
        by_domain = Counter(r["domain"] for r in rows)
        k = self._min_group(p.tenant_id)
        by_role = Counter(r["role"] for r in rows)
        hidden = sum(v for v in by_role.values() if v < k)
        lat = [r["latency_ms"] for r in rows if r["latency_ms"] is not None]
        fb = [r["feedback"] for r in rows if r["feedback"]]
        answered = by_status.get("answered", 0)
        users = len({r["user_id"] for r in rows})
        return {"window_days": days, "questions": total, "distinct_users": users if users >= k else None, "answer_rate": round(answered / total, 3), "partial_rate": round(by_status.get("partial", 0) / total, 3),
                "abstention_rate": round(by_status.get("abstained", 0) / total, 3), "referred": by_status.get("referred", 0), "blocked": by_status.get("blocked", 0) + by_status.get("restricted", 0),
                "average_confidence": round(sum(r["confidence"] for r in rows if r["status"] in ("answered", "partial")) / max(1, answered + by_status.get("partial", 0)), 3),
                "latency_ms": {"p50": percentile(lat, 0.5), "p95": percentile(lat, 0.95)}, "helpful_rate": round(sum(1 for f in fb if f > 0) / len(fb), 3) if fb else None, "feedback_given": len(fb),
                "faq_deflected": sum(1 for r in rows if r["faq_id"]), "by_status": dict(by_status), "by_domain": [{"domain": d, "feature": DOMAINS[d]["code"], "questions": n, "share": round(n / total, 3)} for d, n in by_domain.most_common()],
                "by_role": {r: n for r, n in by_role.items() if n >= k}, "roles_hidden_small_groups": hidden}

    def unanswered(self, p: Principal, days: int = 30, limit: int = 15, min_cluster: int = 2) -> dict:
        p.require("ins.analytics")
        rows = [r for r in self._rows(p, days, with_text=True) if r["status"] in ("abstained", "partial") and not r["sensitive"]]
        items = [{"tokens": tokset(r["normalized"]), "row": r} for r in rows if tokset(r["normalized"])]
        out = []
        for g in cluster(items, 0.5):
            if len(g) < min_cluster:
                continue
            rs = [x["row"] for x in g]
            dom = Counter(r["domain"] for r in rs).most_common(1)[0][0]
            kind = KIND_FOR_DOMAIN.get(dom)
            action = f"Add or update approved '{kind}' records" if kind else f"Approve a document of type {', '.join(DOMAINS[dom]['doc_types']) or 'policy'} covering this topic"
            out.append({"questions": len(rs), "domain": dom, "office": rs[0]["office"], "example": clip(rs[-1]["question"], 160), "first_seen": fmt_date(min(r["created_at"] for r in rs), weekday=False), "last_seen": fmt_date(max(r["created_at"] for r in rs), weekday=False),
                        "abstained": sum(r["status"] == "abstained" for r in rs), "suggested_action": action, "distinct_users": len({r["user_id"] for r in rs})})
        out.sort(key=lambda c: (-c["questions"], c["domain"]))
        return {"window_days": days, "unanswered_questions": len(rows), "clusters": out[:limit], "singletons_not_shown": len(items) - sum(c["questions"] for c in out)}

    def coverage(self, p: Principal, days: int = 90) -> dict:
        p.require("ins.analytics")
        rows = self._rows(p, days)
        vol, ans = Counter(r["domain"] for r in rows), Counter(r["domain"] for r in rows if r["status"] == "answered")
        docs = Counter()
        for r in self.db.query("SELECT doc_type, COUNT(*) AS n FROM documents WHERE tenant_id=? AND approval_state='approved' GROUP BY doc_type", [p.tenant_id]):
            docs[r["doc_type"] or "other"] = r["n"]
        out = []
        for dom, spec in DOMAINS.items():
            kind = KIND_FOR_DOMAIN.get(dom)
            recs = len(self.store.live(p.tenant_id, kind)) if kind else None
            n_docs = sum(docs.get(t, 0) for t in spec["doc_types"])
            v = vol.get(dom, 0)
            rate = round(ans.get(dom, 0) / v, 3) if v else None
            health = "no_sources" if (recs in (0, None)) and n_docs == 0 and dom != "general" else "weak" if rate is not None and rate < 0.6 else "ok" if rate is not None else "unused"
            out.append({"domain": dom, "feature": spec["code"], "questions": v, "answer_rate": rate, "approved_records": recs, "approved_documents": n_docs, "health": health})
        out.sort(key=lambda r: ({"no_sources": 0, "weak": 1, "ok": 2, "unused": 3}[r["health"]], -r["questions"]))
        return {"window_days": days, "domains": out, "domains_without_sources": [r["domain"] for r in out if r["health"] == "no_sources"]}

    def source_usage(self, p: Principal, days: int = 90, limit: int = 15) -> dict:
        p.require("ins.analytics")
        used: Counter = Counter()
        titles: dict[str, str] = {}
        for r in self._rows(p, days):
            for s in jloads(r["sources"], []):
                ident = ("doc:" + s["document_id"]) if s.get("type") == "kb" else (f"rec:{s.get('kind')}:{s.get('key')}")
                used[ident] += 1
                titles[ident] = s.get("title") or ident
        docs = self.db.query("SELECT id,title,doc_type FROM documents WHERE tenant_id=? AND approval_state='approved'", [p.tenant_id])
        never = [{"document_id": d["id"], "title": d["title"], "doc_type": d["doc_type"]} for d in docs if f"doc:{d['id']}" not in used]
        return {"window_days": days, "top_sources": [{"source": titles[k], "kind": k.split(":")[0], "citations": n} for k, n in used.most_common(limit)], "approved_documents_never_cited": never[:limit], "never_cited_count": len(never)}

    def freshness(self, p: Principal, days: int = 90) -> dict:
        p.require("ins.analytics")
        t = now()
        cited: dict[str, int] = {}
        for r in self._rows(p, days):
            for s in jloads(r["sources"], []):
                if s.get("type") == "kb":
                    cited[s["document_id"]] = max(cited.get(s["document_id"], 0), s.get("version") or 0)
        issues = []
        for did, ver in cited.items():
            d = self.db.one("SELECT title,current_version,expires_at,approval_state,effective_from FROM documents WHERE id=?", [did])
            if not d:
                issues.append({"document_id": did, "problem": "cited document no longer exists"})
                continue
            if d["approval_state"] != "approved":
                issues.append({"document_id": did, "title": d["title"], "problem": f"document is now {d['approval_state']}"})
            if ver and ver < d["current_version"]:
                issues.append({"document_id": did, "title": d["title"], "problem": f"answers cited version {ver}; version {d['current_version']} is current"})
            if d["expires_at"] and d["expires_at"] < t + 30 * DAY_S:
                issues.append({"document_id": did, "title": d["title"], "problem": "expired" if d["expires_at"] < t else f"expires {fmt_date(d['expires_at'], weekday=False)}"})
        reviews = self.store.review_due(p)
        return {"window_days": days, "documents_cited": len(cited), "document_issues": issues, "records": reviews}

    def trends(self, p: Principal, days: int = 30, domain: str | None = None) -> dict:
        p.require("ins.analytics")
        need(7 <= days <= 365, "days must be between 7 and 365")
        rows = self._rows(p, days, domain)
        today = to_date(now())
        series = defaultdict(int)
        for r in rows:
            series[to_date(r["created_at"])] += 1
        import datetime as dt
        days_list = [today - dt.timedelta(days=i) for i in range(days - 1, -1, -1)]
        counts = [series.get(d, 0) for d in days_list]
        ma = [round(sum(counts[max(0, i - 6): i + 1]) / len(counts[max(0, i - 6): i + 1]), 2) for i in range(len(counts))]
        mean = statistics.mean(counts) if counts else 0
        sd = statistics.pstdev(counts) if len(counts) > 1 else 0
        spikes = [{"date": d.isoformat(), "questions": c} for d, c in zip(days_list, counts) if sd > 0 and (c - mean) / sd > 2 and c >= 5]
        half = len(counts) // 2
        first, second = sum(counts[:half]), sum(counts[half:])
        return {"domain": domain, "window_days": days, "series": [{"date": d.isoformat(), "questions": c, "moving_average_7d": m} for d, c, m in zip(days_list, counts, ma)], "mean_per_day": round(mean, 2), "spikes": spikes,
                "change_second_half_vs_first_half": round((second - first) / first, 3) if first else None}

    def topics(self, p: Principal, days: int = 30, limit: int = 15) -> list[dict]:
        p.require("ins.analytics")
        rows = [r for r in self._rows(p, days, with_text=True) if not r["sensitive"]]
        items = [{"tokens": tokset(r["normalized"]), "row": r} for r in rows if tokset(r["normalized"])]
        out = []
        for g in cluster(items, 0.45):
            if len(g) < 2:
                continue
            cnt = Counter(t for x in g for t in x["tokens"])
            rs = [x["row"] for x in g]
            out.append({"topic": " ".join(t for t, _ in cnt.most_common(4)), "questions": len(g), "domain": Counter(r["domain"] for r in rs).most_common(1)[0][0], "answer_rate": round(sum(r["status"] == "answered" for r in rs) / len(rs), 2)})
        out.sort(key=lambda t: -t["questions"])
        return out[:limit]

    def office_load(self, p: Principal, days: int = 30) -> list[dict]:
        p.require("ins.analytics")
        rows = self._rows(p, days)
        by: dict[str, dict] = defaultdict(lambda: {"questions": 0, "unanswered": 0, "open_requests": 0, "overdue_requests": 0})
        for r in rows:
            o = r["office"] or "unrouted"
            by[o]["questions"] += 1
            by[o]["unanswered"] += r["status"] in ("abstained", "partial")
        for r in self.db.query("SELECT office,status,sla_due_at FROM ins_requests WHERE tenant_id=? AND status IN ('open','in_progress','waiting_requester')", [p.tenant_id]):
            o = r["office"] or "unrouted"
            by[o]["open_requests"] += 1
            by[o]["overdue_requests"] += bool(r["sla_due_at"] and r["sla_due_at"] < now())
        return sorted(({"office": o, **v} for o, v in by.items()), key=lambda x: -(x["questions"] + x["open_requests"]))

