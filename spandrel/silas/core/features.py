"""SIL019 AI Feature Availability Manager - per-tenant flags, gradual rollout, prerequisites and maintenance interplay."""
from __future__ import annotations
import hashlib
from ..errors import FeatureDisabled, NotFound
from .db import Database, now


class FeatureManager:
    def __init__(self, db: Database, defaults: dict[str, bool] | None = None, prerequisites: dict[str, list[str]] | None = None):
        self.db = db
        self.defaults = defaults or {}
        self.prereq = prerequisites or {}

    def known(self) -> list[str]:
        return sorted(set(self.defaults) | {r["feature"] for r in self.db.query("SELECT DISTINCT feature FROM feature_flags")})

    def set(self, feature: str, enabled: bool, *, tenant_id: str = "*", rollout: float = 1.0, actor: str = "system") -> None:
        rollout = max(0.0, min(1.0, rollout))
        if self.db.execute("UPDATE feature_flags SET enabled=?,rollout=?,updated_by=?,updated_at=? WHERE tenant_id=? AND feature=?",
                           [int(enabled), rollout, actor, now(), tenant_id, feature]) == 0:
            self.db.insert("feature_flags", {"tenant_id": tenant_id, "feature": feature, "enabled": int(enabled), "rollout": rollout,
                                             "updated_by": actor, "updated_at": now()})

    @staticmethod
    def _bucket(feature: str, user_id: str) -> float:
        return int(hashlib.sha256(f"{feature}:{user_id}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF

    def is_enabled(self, feature: str, tenant_id: str = "*", user_id: str = "", _seen=None) -> bool:
        _seen = _seen or set()
        if feature in _seen:
            return False
        _seen.add(feature)
        row = self.db.one("SELECT enabled,rollout FROM feature_flags WHERE tenant_id=? AND feature=?", [tenant_id, feature]) or \
              self.db.one("SELECT enabled,rollout FROM feature_flags WHERE tenant_id='*' AND feature=?", [feature])
        if row is None:
            on, rollout = self.defaults.get(feature, True), 1.0
        else:
            on, rollout = bool(row["enabled"]), row["rollout"]
        if not on:
            return False
        if rollout < 1.0 and (not user_id or self._bucket(feature, user_id) >= rollout):
            return False
        return all(self.is_enabled(p, tenant_id, user_id, _seen) for p in self.prereq.get(feature, []))

    def require(self, feature: str, tenant_id: str = "*", user_id: str = "") -> None:
        if not self.is_enabled(feature, tenant_id, user_id):
            raise FeatureDisabled(f"Feature '{feature}' is not available", detail={"feature": feature})

    def snapshot(self, tenant_id: str = "*", user_id: str = "") -> dict[str, bool]:
        return {f: self.is_enabled(f, tenant_id, user_id) for f in self.known()}
