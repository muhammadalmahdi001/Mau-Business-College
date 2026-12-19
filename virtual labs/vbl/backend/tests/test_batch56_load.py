"""Batch 56: a burst of simultaneous connections must not wait on TCP retries (regression for the 1 s p99 tail found in batch 55: the listen backlog was 5)."""

import os, sys, threading, time, unittest, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("VBL_USER_RATE", "100000")
from http_harness import Harness


class T01_Burst(unittest.TestCase):
    def test_a_burst_of_40_connections_has_no_second_long_stalls(self):
        h = Harness()
        tok = h.token("student")
        lat, lock = [], threading.Lock()

        def worker():
            for _ in range(15):
                t = time.perf_counter()
                with urllib.request.urlopen(
                    urllib.request.Request(
                        h.base + "/auth/me", headers={"Authorization": "Bearer " + tok}
                    ),
                    timeout=30,
                ) as r:
                    r.read()
                with lock:
                    lat.append((time.perf_counter() - t) * 1000)

        ts = [threading.Thread(target=worker) for _ in range(40)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        h.close()
        lat.sort()
        self.assertEqual(len(lat), 600)
        self.assertLess(
            lat[int(len(lat) * 0.99)],
            600,
            "p99 %.0f ms: connections are queueing behind a small listen backlog again"
            % lat[int(len(lat) * 0.99)],
        )
        self.assertLess(lat[-1], 900)


class T02_HostileBodies(unittest.TestCase):
    """Extra keys a client has no business sending (names that collide with what the server passes itself) must be refused or ignored, never crash."""

    def test_reserved_names_in_free_form_bodies_never_cause_a_500(self):
        import re
        from vbl.api.routes import ROUTES

        h = Harness()
        bad = []
        for r in ROUTES:
            if (
                r["method"] not in ("POST", "PUT", "PATCH")
                or r["body"] != "object"
                or r["auth"] != "user"
                or "/auth/" in r["path"]
            ):
                continue
            path = re.sub(r"\{company_id\}", h.cid, r["path"].replace("/api/v1", ""))
            path = re.sub(r"\{(\w+)\}", "x", path)
            for body in (
                {"company_id": h.cid, "actor": "x", "self": 1, "doc_type": "x"},
                {"company_id": "other"},
                {"no_such_field_at_all": 1},
            ):
                c, d = h.api(r["method"], path, body, "admin")
                if c >= 500:
                    bad.append((path, body, c))
        h.close()
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
