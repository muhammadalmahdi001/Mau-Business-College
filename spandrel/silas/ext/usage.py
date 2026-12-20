"""WEB023 Search Quota Monitoring and WEB024 Search Cost Monitoring.

Every search and fetch is recorded in ``web_usage``.  Quotas (per user per day, per tenant per day, per provider per day/month) are enforced *before* a call is made;
costs are summed from each provider's configured price per search.  Crossing 80% and 100% of a quota or of the monthly budget raises one alert per subject per day.
"""
from __future__ import annotations

import calendar
import datetime as dt

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, new_id
from ..errors import RateLimited
from .common import clamp

DEFAULTS = {"web.user_daily_searches": 100, "web.tenant_daily_searches": 3000, "web.user_daily_fetches": 400, "web.monthly_budget": 0.0, "web.budget_hard_stop": False}


class QuotaExceeded(RateLimited):
    code = "quota_exceeded"


def day_start(ts: float | None = None) -> float:
    d = dt.datetime.fromtimestamp(ts or now(), dt.timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    return d.timestamp()


def month_start(ts: float | None = None) -> float:
    d = dt.datetime.fromtimestamp(ts or now(), dt.timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return d.timestamp()


class UsageMonitor:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def _cfg(self, key: str, tenant_id: str):
        return self.app.config.get(key, tenant_id, DEFAULTS[key])

    # ---------------------------------------------------------------- recording
    def record(self, p: Principal, provider: str, kind: str, *, units: int = 1, cost: float = 0.0) -> None:
        self.db.insert("web_usage", {"id": new_id("wu"), "tenant_id": p.tenant_id, "user_id": p.user_id, "provider": provider, "kind": kind, "units": units, "cost": cost, "created_at": now()})
        self._alerts(p.tenant_id, p.user_id)

    def _count(self, tenant_id: str, kind: str, since: float, *, user_id: str | None = None, provider: str | None = None) -> int:
        sql, prm = "SELECT COALESCE(SUM(units),0) FROM web_usage WHERE tenant_id=? AND kind=? AND created_at>=?", [tenant_id, kind, since]
        if user_id:
            sql += " AND user_id=?"
            prm.append(user_id)
        if provider:
            sql += " AND provider=?"
            prm.append(provider)
        return int(self.db.scalar(sql, prm, default=0))

    # ---------------------------------------------------------------- enforcement (WEB023)
    def check_search(self, p: Principal) -> None:
        d0 = day_start()
        user_lim, ten_lim = int(self._cfg("web.user_daily_searches", p.tenant_id)), int(self._cfg("web.tenant_daily_searches", p.tenant_id))
        u = self._count(p.tenant_id, "search", d0, user_id=p.user_id)
        if user_lim and u >= user_lim:
            raise QuotaExceeded(f"daily search limit reached ({u}/{user_lim}); it resets at 00:00 UTC", detail={"scope": "user", "used": u, "limit": user_lim, "resets_at": d0 + 86400})
        t = self._count(p.tenant_id, "search", d0)
        if ten_lim and t >= ten_lim:
            raise QuotaExceeded(f"the college's daily search limit is reached ({t}/{ten_lim})", detail={"scope": "tenant", "used": t, "limit": ten_lim, "resets_at": d0 + 86400})

    def check_fetch(self, p: Principal) -> None:
        lim = int(self._cfg("web.user_daily_fetches", p.tenant_id))
        u = self._count(p.tenant_id, "fetch", day_start(), user_id=p.user_id)
        if lim and u >= lim:
            raise QuotaExceeded(f"daily page-fetch limit reached ({u}/{lim})", detail={"scope": "user", "used": u, "limit": lim, "resets_at": day_start() + 86400})

    def provider_available(self, tenant_id: str, row: dict) -> tuple[bool, str]:
        """False when a provider's own daily/monthly quota or the budget hard-stop rules it out."""
        if row.get("daily_quota") and self._count(tenant_id, "search", day_start(), provider=row["name"]) >= row["daily_quota"]:
            return False, "provider daily quota used up"
        if row.get("monthly_quota") and self._count(tenant_id, "search", month_start(), provider=row["name"]) >= row["monthly_quota"]:
            return False, "provider monthly quota used up"
        if row.get("cost_per_search", 0) > 0 and bool(self._cfg("web.budget_hard_stop", tenant_id)):
            budget = float(self._cfg("web.monthly_budget", tenant_id))
            if budget > 0 and self.month_cost(tenant_id) + row["cost_per_search"] > budget:
                return False, "monthly budget would be exceeded"
        return True, ""

    # ---------------------------------------------------------------- reports
    def status(self, p: Principal) -> dict:
        d0, m0 = day_start(), month_start()
        user_lim, ten_lim, f_lim = (int(self._cfg(k, p.tenant_id)) for k in ("web.user_daily_searches", "web.tenant_daily_searches", "web.user_daily_fetches"))
        u, t, f = self._count(p.tenant_id, "search", d0, user_id=p.user_id), self._count(p.tenant_id, "search", d0), self._count(p.tenant_id, "fetch", d0, user_id=p.user_id)
        provs = []
        for r in self.db.query("SELECT name,daily_quota,monthly_quota FROM web_providers WHERE tenant_id=? ORDER BY priority", [p.tenant_id]):
            provs.append({"provider": r["name"], "daily": {"used": self._count(p.tenant_id, "search", d0, provider=r["name"]), "limit": r["daily_quota"]},
                          "monthly": {"used": self._count(p.tenant_id, "search", m0, provider=r["name"]), "limit": r["monthly_quota"]}})
        pct = lambda used, lim: round(100 * used / lim, 1) if lim else None
        return {"day": dt.datetime.fromtimestamp(d0, dt.timezone.utc).date().isoformat(), "resets_at": d0 + 86400,
                "user_searches": {"used": u, "limit": user_lim, "percent": pct(u, user_lim), "remaining": max(0, user_lim - u) if user_lim else None},
                "tenant_searches": {"used": t, "limit": ten_lim, "percent": pct(t, ten_lim)}, "user_fetches": {"used": f, "limit": f_lim, "percent": pct(f, f_lim)}, "providers": provs}

    def month_cost(self, tenant_id: str, *, user_id: str | None = None) -> float:
        sql, prm = "SELECT COALESCE(SUM(cost),0) FROM web_usage WHERE tenant_id=? AND created_at>=?", [tenant_id, month_start()]
        if user_id:
            sql += " AND user_id=?"
            prm.append(user_id)
        return round(float(self.db.scalar(sql, prm, default=0.0)), 6)

    def cost_report(self, tenant_id: str, *, days: int = 30, group_by: str = "provider") -> dict:
        if group_by not in ("provider", "user", "day"):
            group_by = "provider"
        since = now() - days * 86400
        col = {"provider": "provider", "user": "user_id", "day": "strftime('%Y-%m-%d', created_at, 'unixepoch')" if self.db.dialect == "sqlite" else "to_char(to_timestamp(created_at), 'YYYY-MM-DD')"}[group_by]
        rows = self.db.query(f"SELECT {col} AS grp, SUM(CASE WHEN kind='search' THEN units ELSE 0 END) searches, SUM(CASE WHEN kind='fetch' THEN units ELSE 0 END) fetches, "
                             f"COALESCE(SUM(cost),0) cost FROM web_usage WHERE tenant_id=? AND created_at>=? GROUP BY grp ORDER BY cost DESC, searches DESC", [tenant_id, since])
        total = round(sum(r["cost"] for r in rows), 6)
        m_cost, today = self.month_cost(tenant_id), dt.datetime.fromtimestamp(now(), dt.timezone.utc)
        dim = calendar.monthrange(today.year, today.month)[1]
        elapsed = max(1.0, (now() - month_start()) / 86400)
        projected = round(m_cost / elapsed * dim, 4) if m_cost else 0.0
        budget = float(self._cfg("web.monthly_budget", tenant_id))
        return {"window_days": days, "group_by": group_by, "total_cost": total, "rows": [{group_by: r["grp"], "searches": int(r["searches"] or 0), "fetches": int(r["fetches"] or 0), "cost": round(r["cost"], 6)} for r in rows],
                "month_to_date": m_cost, "projected_month_end": projected, "monthly_budget": budget or None, "budget_used_percent": round(100 * m_cost / budget, 1) if budget else None,
                "on_track": (projected <= budget) if budget else None, "currency": self.app.config.get("web.currency", tenant_id, "USD")}

    # ---------------------------------------------------------------- alerts
    def _alerts(self, tenant_id: str, user_id: str) -> None:
        d = dt.datetime.fromtimestamp(now(), dt.timezone.utc).date().isoformat()
        checks = []
        u_lim = int(self._cfg("web.user_daily_searches", tenant_id))
        if u_lim:
            checks.append(("user_search_quota", user_id, self._count(tenant_id, "search", day_start(), user_id=user_id) / u_lim))
        t_lim = int(self._cfg("web.tenant_daily_searches", tenant_id))
        if t_lim:
            checks.append(("tenant_search_quota", tenant_id, self._count(tenant_id, "search", day_start()) / t_lim))
        budget = float(self._cfg("web.monthly_budget", tenant_id))
        if budget > 0:
            checks.append(("monthly_budget", tenant_id, self.month_cost(tenant_id) / budget))
        for kind, subject, frac in checks:
            frac = round(frac, 6)
            level = 100 if frac >= 1 else 80 if frac >= 0.8 else 0
            if level:
                self.db.insert("web_alerts", {"id": new_id("wal"), "tenant_id": tenant_id, "kind": f"{kind}_{level}", "subject": subject, "detail": jdumps({"fraction": round(frac, 3)}), "day": d, "created_at": now()}, ignore=True)

    def alerts(self, tenant_id: str, *, days: int = 7) -> list[dict]:
        from ..core.util import jloads
        self._alerts(tenant_id, "")                      # budgets can be changed after the spending happened: re-evaluate before reporting
        rows = self.db.query("SELECT kind,subject,detail,day,created_at FROM web_alerts WHERE tenant_id=? AND created_at>=? ORDER BY created_at DESC", [tenant_id, now() - days * 86400])
        return [{**r, "detail": jloads(r["detail"], {})} for r in rows]

    def top_queries(self, tenant_id: str, days: int = 30, limit: int = 15) -> list[dict]:
        return self.db.query("SELECT query, COUNT(*) n, MAX(created_at) last_at FROM web_searches WHERE tenant_id=? AND created_at>=? GROUP BY query ORDER BY n DESC, last_at DESC LIMIT ?", [tenant_id, now() - days * 86400, limit])
