"""Service descriptors for microservices (SIL004/SIL005).  Each feature module is its own service with a
descriptor; `silas.services.runner` can host any one of them as a standalone HTTP microservice."""
from .registry import ServiceDescriptor

SERVICE_PLATFORM = ServiceDescriptor("platform", "service", capabilities=["config", "audit", "events", "jobs", "health", "features", "metering", "tenancy", "sessions"],
    features=[f"SIL{n:03d}" for n in range(1, 26)])
SERVICE_MODELS = ServiceDescriptor("models", "service", capabilities=["llm", "embeddings", "rerank", "model-registry"], depends_on=["platform"],
    optional_packages=["torch", "transformers", "sentence_transformers", "huggingface_hub"], features=[f"MOD{n:03d}" for n in range(1, 36)])
SERVICE_CHAT = ServiceDescriptor("chat", "service", capabilities=["conversation", "intent", "memory"], depends_on=["platform", "models"],
    features=[f"INT{n:03d}" for n in range(1, 31)])
SERVICE_KNOWLEDGE = ServiceDescriptor("knowledge", "service", capabilities=["rag", "search", "ingestion", "citations"], depends_on=["platform", "models"],
    optional_packages=["fitz", "docx", "openpyxl", "pptx", "pytesseract", "pgvector"], features=[f"KNO{n:03d}" for n in range(1, 36)])
SERVICE_EDU = ServiceDescriptor("edu", "service", capabilities=["tutoring", "assessment-generation", "learner-model", "study-planning", "teaching-materials", "analytics", "accessibility", "multilingual"],
    depends_on=["platform", "models", "knowledge", "chat"], optional_packages=["transformers", "sentence_transformers"], features=[f"EDU{n:03d}" for n in range(1, 36)])
SERVICE_DOC = ServiceDescriptor("doc", "service", capabilities=["document-reading", "summarization", "document-qa", "translation", "rewriting", "extraction", "document-search", "conversion", "access-control", "processing-history"],
    depends_on=["platform", "models", "knowledge"], optional_packages=["docx", "openpyxl", "pptx", "pypdf", "fitz", "pytesseract", "reportlab", "transformers", "sentence_transformers"], features=[f"DOC{n:03d}" for n in range(1, 26)])
SERVICE_RES = ServiceDescriptor("res", "service", capabilities=["research-assistant", "literature-analysis", "citations", "statistics", "version-control", "integrity", "research-archive"],
    depends_on=["platform", "models", "knowledge", "doc"], optional_packages=["docx", "reportlab", "transformers", "sentence_transformers"], features=[f"RES{n:03d}" for n in range(1, 31)])
SERVICE_ANA = ServiceDescriptor("ana", "service", capabilities=["data-ingestion", "statistics", "data-quality", "forecasting", "charts", "reports", "natural-language-queries", "business-intelligence", "finance-analysis", "academic-analytics", "formulas", "reproducibility"],
    depends_on=["platform", "models"], optional_packages=["openpyxl", "docx", "reportlab", "chronos", "torch", "transformers"], features=[f"ANA{n:03d}" for n in range(1, 31)])
SERVICE_WEB = ServiceDescriptor("web", "service", capabilities=["web-search", "page-extraction", "source-assessment", "citations", "fact-checking", "multi-source-research", "offline-fallback", "domain-policy"],
    depends_on=["platform", "models"], optional_packages=["pypdf", "fitz"], features=[f"WEB{n:03d}" for n in range(1, 26)])
SERVICE_AGT = ServiceDescriptor("agt", "service", capabilities=["agents", "tools", "workflows", "approvals", "agent-memory", "multi-agent", "scheduling", "evaluation"],
    depends_on=["platform", "models", "knowledge", "web"], features=[f"AGT{n:03d}" for n in range(1, 26)])
SERVICE_INS = ServiceDescriptor("ins", "service", capabilities=["institutional-assistant", "policy-and-handbook", "academic-calendar", "programme-and-course-information", "admissions", "registration", "examinations-and-assessment", "fees", "service-desk", "library", "ict-support", "quality-assurance", "reporting", "administrative-documents", "knowledge-analytics", "faq-intelligence", "announcements", "service-navigation", "workflow-assistance", "decision-support"],
    depends_on=["platform", "models", "knowledge"], features=[f"INS{n:03d}" for n in range(1, 26)])
SERVICE_SEC = ServiceDescriptor("sec", "service", capabilities=["authentication", "access-control", "data-isolation", "data-classification", "sensitive-data-detection", "prompt-injection-defence", "malicious-document-detection", "output-validation", "tool-guard", "secrets", "audit", "monitoring", "retention", "consent", "incidents", "compliance", "governance", "human-oversight", "backup-security"],
    depends_on=["platform"], features=[f"SEC{n:03d}" for n in range(1, 31)])
SERVICE_INTG = ServiceDescriptor("intg", "service", capabilities=["portal-api", "lms-api", "sso", "user-sync", "profile-sync", "role-sync", "course-sync", "programme-sync", "calendar-sync", "timetable", "learning-resources", "support-integration", "library-integration", "notifications", "activity-reporting", "integration-health", "api-versioning", "webhooks", "failure-recovery", "cross-system-audit"],
    depends_on=["platform", "knowledge", "ins", "sec"], features=[f"INTG{n:03d}" for n in range(1, 26)])
SERVICE_ADM = ServiceDescriptor("adm", "service", capabilities=["administration-dashboard", "user-management", "role-management", "permission-management", "model-administration", "module-management", "feature-activation", "usage-cost-performance-dashboards", "knowledge-administration", "moderation", "feedback-management", "model-evaluation", "prompt-management", "system-logs", "backup-administration", "maintenance-management", "implementation-register", "dependency-register", "configuration-export", "administration-reports"],
    depends_on=["platform", "models", "knowledge", "sec"], features=[f"ADM{n:03d}" for n in range(1, 31)])
SERVICE_OPS = ServiceDescriptor("ops", "service", capabilities=["request-metrics", "performance-monitoring", "api-monitoring", "resource-monitoring", "centralized-logging", "alerting", "horizontal-scaling", "dependency-management", "offline-detection", "dependency-health", "migration-administration", "database-recovery", "container-lint", "environment-validation", "deployment-documentation", "load-testing", "disaster-recovery", "production-readiness"],
    depends_on=["platform", "adm", "sec"], features=[f"OPS{n:03d}" for n in (2, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 17, 18, 19, 20, 21, 24, 25, 26, 30)])
ALL_SERVICES = [SERVICE_PLATFORM, SERVICE_MODELS, SERVICE_CHAT, SERVICE_KNOWLEDGE, SERVICE_EDU, SERVICE_DOC, SERVICE_RES, SERVICE_ANA, SERVICE_WEB, SERVICE_AGT, SERVICE_INS, SERVICE_SEC, SERVICE_INTG, SERVICE_ADM, SERVICE_OPS]
