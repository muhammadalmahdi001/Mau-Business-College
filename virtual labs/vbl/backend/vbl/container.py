from .db import Database
from .services.platform import PlatformService
from .services.company import CompanyService
from .services.competency import CompetencyService
from .services.assessment import AssessmentService
from .services.accounting import AccountingService
from .services.subledger import SubledgerService
from .services.banking import BankingService
from .services.inventory import InventoryService
from .services.trade import TradeService
from .services.pettycash import PettyCashService
from .services.payroll import PayrollService
from .services.fixedassets import FixedAssetService
from .services.budget import BudgetService
from .services.tax import TaxService
from .services.management import ManagementAccountingService
from .services.assurance import AssuranceService
from .services.treasury import TreasuryService
from .services.journal_workflow import JournalWorkflowService
from .services.ledger_controls import LedgerControlsService
from .services.procurement import ProcurementService
from .services.integration import IntegrationService
from .services.enterprise import EnterpriseService
from .services.enterprise23 import Enterprise23
from .services.registers import InstRegisters
from .services.settings import SettingsService
from .services.analytics import AnalyticsService
from .services.printing import PrintService
from .services.security_controls import SecurityControlsService
from .services.accounting_errors import AccountingErrorsService
from .services.webhooks import WebhookService
from .services.api_reads import ApiReadService
from .services.scenario_library import ScenarioLibraryService
from .services.team import TeamService
from .services.ai_governance import AiGovernanceService
from .services.exchange import DataExchangeService
from .services.email_outbox import EmailService
from .services.password_reset import PasswordResetService
from .services.deadlines import DeadlinesService
from .services.sim_engines import SimEngineService
from .services.coaching import CoachingService
from .services.ai_assist import AssistService
from .services.negotiation import NegotiationService
from .services.lms import LmsService
from .services.integrations_offline import (
    SisService,
    StorageService,
    LearningLinksService,
)
from .services.batch45 import Batch45Service, AttachmentPortal
from .services.personas import PersonaService
from .services.batch49 import (
    PrivacyErasure,
    EventMail,
    FeedbackRelease,
    RolePlayEvidence,
)
from .services.batch50 import (
    LiveAttendance,
    LibraryLending,
    SisSchedule,
    LmsGrades,
    ScenarioDirector,
)
from .services.connectors import Outbound, ConnectorSettings, ModelGateway
from .services.idp import OidcService, LtiService
from .services.batch52 import (
    PaymentService,
    OneRosterService,
    ProviderAttendance,
    LibraryFines,
    CurriculumReferences,
    PortalRubricMap,
)


class VBL:
    """Wires the domain services around one database. Both the HTTP layer and the tests use this."""

    def __init__(self, db_path=":memory:"):
        self.db = Database(db_path)
        self.outbound = Outbound()  # batch 52: the only way out to another system
        self.platform = PlatformService(self.db)
        self.company = CompanyService(self.db)
        self.competency = CompetencyService(self.db)
        self.assessment = AssessmentService(self.db)
        self.accounting = AccountingService(self.db, self.company)
        self.tax = TaxService(self.db, self.accounting)
        self.subledger = SubledgerService(self.db, self.accounting, self.tax)
        self.banking = BankingService(self.db, self.accounting, self.competency)
        self.inventory = InventoryService(self.db, self.accounting)
        self.trade = TradeService(
            self.db, self.accounting, self.subledger, self.inventory, self.tax
        )
        self.pettycash = PettyCashService(self.db, self.accounting)
        self.payroll = PayrollService(self.db, self.accounting)
        self.assets = FixedAssetService(self.db, self.accounting)
        self.budget = BudgetService(self.db, self.accounting)
        self.management = ManagementAccountingService(self.db, self.accounting)
        self.assurance = AssuranceService(self.db, self.company, self.accounting)
        self.treasury = TreasuryService(self.db, self.accounting, self.subledger)
        self.journal_workflow = JournalWorkflowService(self.db, self.accounting)
        self.ledger_controls = LedgerControlsService(
            self.db, self.accounting, self.journal_workflow
        )
        self.procurement = ProcurementService(
            self.db, self.accounting, self.company, self.trade
        )
        # Batch 65 — VBI series: MAU main-portal integration
        self.integration = IntegrationService(self.db, self.platform)
        # Batch 20 — generic register engine + read-only analytics
        self.enterprise = Enterprise23(
            self.db, self.company, self.accounting, self.subledger, self.inventory
        )
        self.analytics = AnalyticsService(self.db, self.company, self.accounting)
        self.enterprise.payroll = self.payroll
        self.enterprise.attach(self.trade, self.subledger, self.competency)
        self.enterprise.attach(self.trade, self.subledger, self.competency)
        # Batch 21 — institution-level registers, settings/API keys
        self.registers = InstRegisters(self.db, self.company, self.competency)
        self.analytics.registers = (
            self.registers
        )  # BI014/BI015/BI017 read the institution registers
        self.settings = SettingsService(self.db)
        # Batch 24 — printable PDF documents, print log and verification
        self.printing = PrintService(self.db, self)
        # Batch 25 — security controls (MFA, devices, uploads, retention, privacy, exports, backups)
        self.secctl = SecurityControlsService(self.db, self.platform)
        # Batch 26 — accounting errors register / prepared trial balance feedback (AC024)
        self.errors = AccountingErrorsService(
            self.db, self.accounting, self.journal_workflow, self.ledger_controls
        )
        # Batch 27 — webhook engine (API017)
        self.webhooks = WebhookService(self.db)
        self.apiread = ApiReadService(
            self
        )  # read side of the public API (API003-API016)
        self.scenario_library = ScenarioLibraryService(
            self.db, self.registers
        )  # PA007 / SX013 / TX013 / BM054
        # Batch 28 — team companies, department messaging and interdepartmental requests (VB100-VB102)
        self.team = TeamService(self.db, self.company)
        # Batch 28 — AI governance layer (AI041-AI059, BI016); no model is bundled, providers plug in
        self.ai = AiGovernanceService(self)
        # Batch 28 — data import framework (IN015) and accounting export (IN010)
        self.exchange = DataExchangeService(self)
        # Batch 29 — email integration (IN004): outbox, suppression list, SMTP transport
        self.email = EmailService(self.db)
        self.deadlines = DeadlinesService(
            self.db, self.enterprise, self.registers
        )  # batch 41: FE-DASH-02
        self.pwreset = PasswordResetService(
            self.db, self.email, self.platform
        )  # batch 41: forgot password (SXSEC003)
        # Batch 30 — simulated world (AI036-040), hints and difficulty (AI027/028), offline integrations (IN002, IN006-IN008)
        self.sim = SimEngineService(self)
        self.coach = CoachingService(self)
        # Batch 31 — rule-based assistants (AI029-035), negotiation counterparts (AI016/017), LMS gradebook exchange (IN001)
        self.assist = AssistService(self)
        self.nego = NegotiationService(self)
        self.lms = LmsService(self)
        self.sis = SisService(self.db, self.competency)
        self.storage = StorageService(self)
        self.links = LearningLinksService(self)
        # Batch 45 — rules behind the routes the frontend was blocked on; attachment portal over the institution registers
        self.b45 = Batch45Service(self)
        self.attach = AttachmentPortal(self)
        # Batch 48 — role-play personas AI001-AI026 (rule-based, no model)
        self.personas = PersonaService(self)
        # Batch 49 — erasure workflow, event-driven e-mail
        self.erasure = PrivacyErasure(self)
        self.eventmail = EventMail(self)
        self.feedback = FeedbackRelease(self)
        self.roleplay_evidence = RolePlayEvidence(self)
        # Batch 50 - live-session attendance (IN007), library lending (IN008), scheduled roster sync (IN002), LMS grade read-back (IN001)
        self.attendance = LiveAttendance(self)
        self.lending = LibraryLending(self)
        self.sis_schedule = SisSchedule(self)
        self.lms_grades = LmsGrades(self)
        self.director = ScenarioDirector(self)
        # Batch 52 - connectors, a real model path, OIDC / LTI, payments, OneRoster, provider attendance, fines, verified references, rubric map
        self.connectors = ConnectorSettings(self)
        self.models = ModelGateway(self)
        self.ai.register_provider("anthropic", self.models.provider("anthropic"))
        self.ai.register_provider("openai", self.models.provider("openai"))
        self.oidc = OidcService(self)
        self.lti = LtiService(self)
        self.payments = PaymentService(self)
        self.oneroster = OneRosterService(self)
        self.attendance_import = ProviderAttendance(self)
        self.fines = LibraryFines(self)
        self.curriculum_refs = CurriculumReferences(self)
        self.rubric_map = PortalRubricMap(self)
        self.assessment.rubric_map = self.rubric_map
