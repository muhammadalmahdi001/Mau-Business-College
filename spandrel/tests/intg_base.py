from __future__ import annotations

from silas.intg.common import Clock
from tests.mock_portal import MockPortal
from tests.sec_base import SecBase


class IntgBase(SecBase):
    def setUp(self):
        super().setUp()
        self.mock = MockPortal()
        self.addCleanup(self.mock.stop)
        self._sleep = Clock.sleep
        Clock.sleep = staticmethod(lambda s: None)
        self.addCleanup(setattr, Clock, "sleep", self._sleep)
        self.app.config.set("intg.allow_loopback", True, tenant_id=self.t)
        self.hub = self.app.intg
        self.admin = self.users["admin"]
        for name, kind in (("portal", "portal"), ("lms", "lms"), ("library", "library"), ("helpdesk", "support"), ("notifier", "notify")):
            self.hub.registry.save(self.admin, name, kind, self.mock.url, auth_type="bearer", secret=f"secret-{name}", options={"retries": 1})

    def run_sync(self, name, **kw):
        kw.setdefault("dry_run", False)
        return self.hub.engines[name].run(self.users["registrar"], **kw)
