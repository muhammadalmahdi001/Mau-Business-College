"""Wires the EDU (academic intelligence) subsystem into a SilasApp as ``app.edu``."""
from __future__ import annotations
from types import SimpleNamespace

from .accessibility import AccessibilityService
from .adaptive import AdaptiveService
from .analytics import AnalyticsService
from .artifacts import ArtifactStore
from .cases import CaseService
from .curriculum import CurriculumService
from .explain import ExplainService
from .feedback import FeedbackService
from .integrity import IntegrityGuard
from .knowledgemap import KnowledgeMapService
from .language import LanguageService
from .mastery import MasteryService
from .outcomes import OutcomeService
from .qa import QAService
from .questions import QuestionService
from .references import ReferenceService
from .resources import ResourceService
from .summarize import SummarizeService
from .teaching import TeachingService
from .tutor import TutorService

EDU_FEATURES = ("edu.curriculum", "edu.tutor", "edu.explain", "edu.questions", "edu.planning", "edu.teaching", "edu.analytics", "edu.language", "edu.accessibility", "edu.references", "edu.summarize", "edu.qa", "edu.competency")
CONFIG_DEFAULTS = {"edu.integrity.enabled": True, "edu.integrity.similarity_threshold": 0.55, "edu.competency.min_evidence_types": 2, "edu.analytics.min_group": 5,
                   "edu.qa.allow_general": True, "edu.items.require_second_reviewer": False, "edu.references.online_verify": False}


def install_edu(app) -> None:
    for f in EDU_FEATURES:
        app.features.defaults.setdefault(f, True)
    cur = CurriculumService(app)
    mastery = MasteryService(app, cur)
    integrity = IntegrityGuard(app, cur)
    artifacts = ArtifactStore(app, cur)
    explain = ExplainService(app, cur, mastery)
    questions = QuestionService(app, cur, mastery)
    resources = ResourceService(app, cur, mastery)
    analytics = AnalyticsService(app, cur, mastery)
    app.edu = SimpleNamespace(
        curriculum=cur, mastery=mastery, integrity=integrity, artifacts=artifacts, explain=explain, questions=questions, resources=resources, analytics=analytics,
        knowledgemap=KnowledgeMapService(app, cur), tutor=TutorService(app, cur, mastery, integrity), adaptive=AdaptiveService(app, cur, mastery, artifacts), cases=CaseService(app, cur, artifacts),
        outcomes=OutcomeService(app, cur, mastery), references=ReferenceService(app), feedback=FeedbackService(app, cur), summarize=SummarizeService(app, cur, artifacts),
        qa=QAService(app, cur, integrity))
    app.edu.language = LanguageService(app, cur, explain)
    app.edu.accessibility = AccessibilityService(app, explain)
    app.edu.teaching = TeachingService(app, cur, mastery, questions, resources, artifacts, analytics)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)

    def health():
        return {"status": "healthy", "courses": app.db.scalar("SELECT COUNT(*) FROM edu_courses", default=0), "items": app.db.scalar("SELECT COUNT(*) FROM edu_items", default=0),
                "models_available": bool(app.model_registry.list_models(app.settings.default_tenant, enabled_only=True))}
    app.health.register("edu", health)
