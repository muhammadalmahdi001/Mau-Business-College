"""Assembles the INS subsystem and installs it into a SilasApp as ``app.ins``.

Order matters only for construction: the record store comes first (every domain registers its record kinds with it), then the domain services, then the services that combine
them (the assistant, reporting, analytics).  Background work (service-level breaches, workflow overdue reminders, FAQ source checks, announcement scheduling, question retention)
runs as one maintenance job every ten minutes and one nightly job.
"""
from __future__ import annotations

import time
from types import SimpleNamespace

from .admindocs import AdminDocService
from .admissions import AdmissionService
from .analytics import KnowledgeAnalytics
from .announcements import AnnouncementService
from .assistant import InstitutionalAssistant
from .calendar import CalendarService
from .decisions import DecisionService
from .desks import DeskAssistants
from .digest import DigestService
from .exams import ExamService
from .faq import FaqService
from .fees import FeeService
from .ict import IctService
from .importer import RecordImporter
from .kbdomain import KnowledgeDomain
from .library import LibraryService
from .navigation import NavigationService
from .processes import ProcessService
from .programmes import ProgrammeService
from .quality import QualityService
from .readiness import ReadinessAudit
from .records import RecordStore
from .registration import RegistrationService
from .reporting import ReportService
from .router import DomainRouter
from .support import SupportDesk

INS_FEATURES = tuple(f"ins.{n}" for n in ("assistant", "policy", "handbook", "calendar", "programmes", "courses", "admissions", "registration", "examinations", "assessment", "fees", "student_support",
                                          "trainer_support", "registrar", "library", "ict", "quality", "reporting", "admin_docs", "analytics", "faq", "announcements", "navigation", "workflows", "decisions"))
CONFIG_DEFAULTS = {"ins.records_cache_ttl_s": 5.0, "ins.allow_self_approval": False, "ins.sla_hours": {"urgent": 4, "high": 24, "normal": 72, "low": 120}, "ins.max_open_requests_per_user": 10,
                   "ins.auto_close_resolved_days": 7, "ins.min_group_size": 5, "ins.faq_match_threshold": 0.72, "ins.question_retention_days": 180, "ins.decision_requires_second_person": True,
                   "ins.max_open_cases_per_process": 1, "ins.moderation_percent": 10, "ins.moderation_minimum": 5, "ins.emergency_contacts": []}


def install_ins(app) -> None:
    for f in INS_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    store = RecordStore(app)
    router = DomainRouter(app, store)
    cal = CalendarService(app, store)
    prog = ProgrammeService(app, store)
    adm = AdmissionService(app, store, cal, prog)
    reg = RegistrationService(app, store, cal, prog)
    exams = ExamService(app, store, cal)
    fees = FeeService(app, store, cal, prog)
    kb = KnowledgeDomain(app)
    desk = SupportDesk(app, store)
    desks = DeskAssistants(app, store, desk, cal, prog, exams)
    nav = NavigationService(app, store, cal)
    lib = LibraryService(app, store, cal)
    ict = IctService(app, store, desk)
    qa = QualityService(app, store)
    analytics = KnowledgeAnalytics(app, store)
    faq = FaqService(app, store)
    ann = AnnouncementService(app, store, cal, reg)
    proc = ProcessService(app, store, cal)
    dec = DecisionService(app, store, kb)
    rep = ReportService(app, store, analytics, desk, proc, faq, qa, prog, cal)
    docs = AdminDocService(app, store)
    ins = SimpleNamespace(store=store, router=router, calendar=cal, programmes=prog, admissions=adm, registration=reg, exams=exams, fees=fees, kb=kb, desk=desk, desks=desks, navigation=nav, library=lib, ict=ict,
                          quality=qa, analytics=analytics, faq=faq, announcements=ann, processes=proc, decisions=dec, reporting=rep, admindocs=docs)
    ins.importer = RecordImporter(app, store)
    ins.readiness = ReadinessAudit(app, store, ins)
    ins.digest = DigestService(app, ins)
    ins.assistant = InstitutionalAssistant(app, ins)
    from .carryover import Escalation, Exports, FloodControl, GlobalSearch, SessionMemory, StarterPack
    ins.memory = SessionMemory(app)
    ins.escalation = Escalation(app, ins)
    ins.flood = FloodControl(app)
    ins.starter = StarterPack(app, store)
    ins.search = GlobalSearch(app, ins)
    ins.exports = Exports(app)
    app.ins = ins

    def maintenance(job) -> dict:
        return {"sla": desk.sla_scan(), "cases": proc.overdue_scan(), "announcements": ann.expire_scan(), "faq": faq.review_scan()}

    def nightly(job) -> dict:
        return {"questions_purged": ins.assistant.purge(), "faq": faq.review_scan(), "sessions_purged": ins.memory.purge()}
    app.jobs.register("ins.maintenance", maintenance)
    app.jobs.register("ins.nightly", nightly)
    app.scheduler.schedule("ins.maintenance", "ins.maintenance", 600, start_in=120)
    app.scheduler.schedule("ins.nightly", "ins.nightly", 86400, start_in=3600)

    def health() -> dict:
        overdue = app.db.scalar("SELECT COUNT(*) FROM ins_requests WHERE status IN ('open','in_progress') AND sla_due_at<?", [time.time()], default=0)
        flagged = app.db.scalar("SELECT COUNT(*) FROM ins_faq WHERE needs_review=1 AND deleted_at IS NULL", default=0)
        return {"status": "healthy" if overdue < 25 else "degraded", "overdue_requests": overdue, "faqs_needing_review": flagged, "record_kinds": len(store.kinds)}
    app.health.register("ins", health)
    if getattr(app, "agt", None) is not None:
        from ..agt.tools_ext import install_extension_tools
        ins.agent_tools = install_extension_tools(app)
