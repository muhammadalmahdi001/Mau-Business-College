"""SIL020 AI Usage Metering Engine - metrics, rollups and hard/soft quota enforcement."""
from __future__ import annotations
import time
from ..errors import RateLimited
from .db import Database, now
from .util import jdumps


class UsageMeter:
    def __init__(self, db: Database, config=None):
        self.db, self.config = db, config

    def record(self, metric: str, quantity: float = 1, *, tenant_id: str | None = None, user_id: str | None = None, dimension: str | None = None) -> None:
        self.db.insert("usage_meter", {"tenant_id": tenant_id, "user_id": user_id, "metric": metric, "quantity": quantity,
                                       "dimension": dimension, "created_at": now()})

    def total(self, metric: str, *, tenant_id: str | None = None, user_id: str | None = None, since: float | None = None) -> float:
        sql, p = "SELECT COALESCE(SUM(quantity),0) FROM usage_meter WHERE metric=?", [metric]
        for col, v in (("tenant_id", tenant_id), ("user_id", user_id)):
            if v:
                sql += f" AND {col}=?"; p.append(v)
        if since:
            sql += " AND created_at>=?"; p.append(since)
        return float(self.db.scalar(sql, p, default=0))

    def summary(self, *, tenant_id: str | None = None, since: float | None = None, group_by: str = "metric") -> list[dict]:
        if group_by not in ("metric", "user_id", "dimension"):
            raise ValueError("bad group_by")
        sql, p = f"SELECT {group_by} k, SUM(quantity) total, COUNT(*) events FROM usage_meter WHERE 1=1", []
        if tenant_id:
            sql += " AND tenant_id=?"; p.append(tenant_id)
        if since:
            sql += " AND created_at>=?"; p.append(since)
        return self.db.query(sql + f" GROUP BY {group_by} ORDER BY total DESC", p)

    def timeseries(self, metric: str, *, bucket_s: int = 3600, since: float | None = None, tenant_id: str | None = None) -> list[dict]:
        since = since or now() - 24 * 3600
        sql = "SELECT CAST(created_at/? AS INTEGER)*? b, SUM(quantity) v FROM usage_meter WHERE metric=? AND created_at>=?"
        p: list = [bucket_s, bucket_s, metric, since]
        if tenant_id:
            sql += " AND tenant_id=?"; p.append(tenant_id)
        return self.db.query(sql + " GROUP BY b ORDER BY b", p)

    def check_quota(self, metric: str, *, tenant_id: str, user_id: str | None = None, window_s: float = 86400) -> None:
        """Quotas live in config as `quota.<metric>.user` / `quota.<metric>.tenant` (per window)."""
        if not self.config:
            return
        since = now() - window_s
        for scope, key, uid in (("user", f"quota.{metric}.user", user_id), ("tenant", f"quota.{metric}.tenant", None)):
            limit = self.config.get(key, tenant_id)
            if limit is None or (scope == "user" and not user_id):
                continue
            used = self.total(metric, tenant_id=tenant_id, user_id=uid, since=since)
            if used >= float(limit):
                raise RateLimited(f"{scope} quota for {metric} exhausted", detail={"limit": limit, "used": used, "scope": scope})
