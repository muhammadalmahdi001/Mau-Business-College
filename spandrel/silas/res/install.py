"""Wires the RES (research intelligence) subsystem into a SilasApp as ``app.res``."""
from __future__ import annotations
from types import SimpleNamespace

from .analysis import AnalysisService
from .appraisal import AppraisalService
from .archive import ArchiveService
from .assistant import AssistantService
from .common import Analyses, Projects
from .evidence import EvidenceService
from .integrity import IntegrityService
from .literature import LiteratureService
from .proposal import ProposalService
from .report import ReportService, ResultsService
from .sources import DiscoveryService, ReliabilityService
from .timeline import TimelineService
from .topics import TopicsService
from .vcs import VersionControl
from .workspace import WorkspaceService

RES_FEATURES = ("res.assistant", "res.topics", "res.questions", "res.proposal", "res.literature", "res.review", "res.discovery", "res.classification", "res.reliability", "res.evidence", "res.compare", "res.gaps", "res.method",
                "res.stats", "res.report", "res.citations", "res.bibliography", "res.refcheck", "res.docanalysis", "res.argument", "res.factcheck", "res.contradictions", "res.timeline", "res.workspace", "res.export",
                "res.collaboration", "res.vcs", "res.appraisal", "res.integrity", "res.archive")
CONFIG_DEFAULTS = {"res.external_search": False, "res.providers": ["crossref", "openalex"], "res.crossref_url": "https://api.crossref.org", "res.openalex_url": "https://api.openalex.org"}


def install_res(app) -> None:
    for f in RES_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    projects, analyses = Projects(app), Analyses(app)
    ws = WorkspaceService(app, projects, analyses)
    evidence = EvidenceService(app, projects, analyses, ws)
    discovery = DiscoveryService(app, projects, analyses, ws)
    app.res = SimpleNamespace(projects=projects, analyses=analyses, workspace=ws, evidence=evidence, discovery=discovery, reliability=ReliabilityService(app, projects, analyses, ws), literature=LiteratureService(app, projects, analyses, evidence),
                              timeline=TimelineService(app, projects, analyses, ws.notify), vcs=VersionControl(app, projects), topics=TopicsService(app, projects, analyses), proposal=ProposalService(app, projects, analyses),
                              appraisal=AppraisalService(app, projects, analyses), integrity=IntegrityService(app, projects, analyses, discovery), analysis=AnalysisService(app, projects, analyses),
                              assistant=AssistantService(app, projects, analyses), results=ResultsService(app, projects, analyses), report=ReportService(app, projects, analyses), archive=ArchiveService(app, projects, analyses))

    def health():
        return {"status": "healthy", "projects": app.db.scalar("SELECT COUNT(*) FROM res_projects", default=0), "sources": app.db.scalar("SELECT COUNT(*) FROM res_sources", default=0), "external_search": bool(app.config.get("res.external_search", default=False)),
                "models_available": bool(app.model_registry.list_models(app.settings.default_tenant, enabled_only=True))}
    app.health.register("res", health)
