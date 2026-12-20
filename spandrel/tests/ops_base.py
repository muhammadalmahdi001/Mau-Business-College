"""Fixture for the OPS tests: the ADM fixture plus helpers for traffic, stored metric minutes and logs."""
from __future__ import annotations

import json
import logging
import time

from tests.adm_base import AdmBase


class OpsBase(AdmBase):
    def setUp(self):
        super().setUp()
        self.o = self.app.ops
        self.admin = self.u["admin"]

    def traffic(self, n=20, path="/me", who="admin"):
        for _ in range(n):
            self.c[who].get(path)

    def fake_minutes(self, route="/x", method="GET", count=100, e5xx=0, e4xx=0, p_ms=50.0, minutes_ago=1, node=None):
        """Writes a stored metric minute directly, so tests can describe past traffic exactly."""
        from silas.ops.metrics import BUCKETS_MS, bucket_index
        buckets = [0] * (len(BUCKETS_MS) + 1)
        buckets[bucket_index(p_ms)] = count
        self.app.db.insert("ops_metric_minutes", {"ts": int(time.time() // 60) - minutes_ago, "method": method, "route": route, "node": node or self.o.metrics.node, "count": count, "e4xx": e4xx, "e5xx": e5xx,
                                                  "sum_ms": count * p_ms, "max_ms": p_ms, "buckets": json.dumps(buckets)})

    def log(self, level, msg, name="silas.test"):
        logging.getLogger(name).log(getattr(logging, level), msg)
