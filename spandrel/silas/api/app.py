"""Builds WSGI applications: the combined gateway app and per-microservice apps."""
from __future__ import annotations
from ..core.config import Settings
from ..core.lifecycle import SilasApp
from . import routes_chat, routes_doc, routes_edu, routes_knowledge, routes_models, routes_ana, routes_platform, routes_res, routes_web, routes_agt, routes_ins, routes_intg, routes_sec, routes_adm, routes_ops, routes_localauth
from .framework import Router, WsgiApp

# Standalone email/password sign-in (SPANDREL_ADMIN_* env) lives with the platform service under /auth.
routes_platform.R.routes.extend(routes_localauth.R.routes)

SERVICE_ROUTERS = {"platform": routes_platform.R, "models": routes_models.R, "chat": routes_chat.R, "knowledge": routes_knowledge.R, "edu": routes_edu.R, "doc": routes_doc.R, "res": routes_res.R, "ana": routes_ana.R, "web": routes_web.R, "agt": routes_agt.R, "ins": routes_ins.R, "sec": routes_sec.R, "intg": routes_intg.R, "adm": routes_adm.R, "ops": routes_ops.R}
SERVICE_PREFIXES = {"platform": ("/health", "/auth", "/me", "/features", "/admin", "/sessions"), "models": ("/models",), "chat": ("/chat",), "knowledge": ("/knowledge",), "edu": ("/edu",), "doc": ("/doc",), "res": ("/res",), "ana": ("/ana",), "web": ("/web",), "agt": ("/agt",), "ins": ("/ins",), "sec": ("/sec",), "intg": ("/intg",), "adm": ("/adm",), "ops": ("/ops",)}


def build_router(services: list[str] | None = None) -> Router:
    r = Router()
    for name in services or list(SERVICE_ROUTERS):
        r.routes.extend(SERVICE_ROUTERS[name].routes)
    return r


class BoundApp(WsgiApp):
    """WsgiApp that injects the SilasApp and the route table into every request environment."""

    def __call__(self, environ, start_response):
        environ["silas.app"] = self.app
        environ["silas.routes"] = self.router.table()
        return super().__call__(environ, start_response)


def create_wsgi(silas_app: SilasApp | None = None, services: list[str] | None = None, cors: list[str] | None = None) -> BoundApp:
    app = silas_app or SilasApp.create(Settings.from_env())
    return BoundApp(app, build_router(services), cors_origins=cors)
