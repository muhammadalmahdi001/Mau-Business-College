"""Small helpers shared by the administration dashboards."""
from __future__ import annotations

import datetime as dt

EAT = dt.timezone(dt.timedelta(hours=3))


def since(days: float = 0, hours: float = 0, ref: float | None = None) -> float:
    import time
    return (ref or time.time()) - days * 86400 - hours * 3600


def percentile(values: list[float], pct: float) -> float | None:
    """Nearest-rank percentile; None for an empty list."""
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, int(round(pct / 100 * (len(ordered) - 1)))))
    return round(ordered[index], 1)


def ratio(part: float, whole: float, digits: int = 3) -> float | None:
    return round(part / whole, digits) if whole else None


def day_key(ts: float) -> str:
    return dt.datetime.fromtimestamp(ts, EAT).strftime("%Y-%m-%d")


def hour_key(ts: float) -> str:
    return dt.datetime.fromtimestamp(ts, EAT).strftime("%Y-%m-%d %H:00")


def fill_days(series: dict[str, float], days: int, ref: float | None = None) -> list[dict]:
    """Every day in the window appears, with zero where nothing happened, so a chart has no gaps."""
    import time
    end = dt.datetime.fromtimestamp(ref or time.time(), EAT).date()
    out = []
    for i in range(days - 1, -1, -1):
        key = (end - dt.timedelta(days=i)).strftime("%Y-%m-%d")
        out.append({"day": key, "value": series.get(key, 0)})
    return out


def bounded(value: int, low: int, high: int) -> int:
    return max(low, min(high, value))


def is_operator(app, tenant_id: str) -> bool:
    """The platform operator is the installation's own (default) tenant.  Backups, the global maintenance switch, exceptions, failed jobs, service health, package lists and every OPS view describe the
    whole installation, so they are open to the operator's administrators only - another college sharing the installation must never see or trigger them."""
    return tenant_id == app.settings.default_tenant


def require_operator(app, tenant_id: str, what: str = "this") -> None:
    from ..errors import Forbidden
    if not is_operator(app, tenant_id):
        raise Forbidden(f"{what} describes the whole installation and is available to the platform operator only")
