"""Batch-6 implementation status: the INS module (INS001-INS025, ``ins`` microservice), plus the batch-5 carry-overs delivered with it (agent tools for ANA/DOC/RES/EDU/INS, workflow dry-run, privacy export).

Status vocabulary as in batch1.py.  INS answers from *approved institutional records* (calendar, programmes, fees, rules ...) and *approved knowledge-base documents*; figures, dates and deadlines are never
produced by a model.  Where a result depends on how well the college's own data is written (document retrieval, notice extraction, question clustering) it is marked YELLOW.
The assistants read no student records: personal marks, balances and attendance arrive with the portal integration (INTG module, a later batch), so questions about them are answered with the rules
and the calculators, and the person is told the assistant cannot see their record.
"""
I, IR = "silas/ins/", "silas/api/routes_ins.py"
INSCOMMON = [I + "common.py", I + "records.py"]


def row(service, status, files, limitation, missing=(), ui=True):
    return (service, status, list(files), limitation, list(missing), ui)


B6 = {
    "INS001": row("ins", "YELLOW", [I + "assistant.py", I + "router.py", I + "records.py", I + "importer.py", I + "readiness.py", I + "digest.py", I + "install.py", IR], "routing is rule-based with explainable evidence; answers are composed only from approved records and documents; an optional model re-wording is accepted only if it adds no number, date, amount or contact; routing keyword tables are English with a few Kiswahili terms and need tuning on real questions"),
    "INS002": row("ins", "YELLOW", [I + "kbdomain.py", I + "assistant.py", IR], "answers carry document, clause and version, warn about expiring, superseded and conflicting sources, and list obligations/prohibitions/entitlements; quality depends on the documents ingested and on text extraction (scanned PDFs without a text layer give nothing)"),
    "INS003": row("ins", "YELLOW", [I + "kbdomain.py", I + "assistant.py", IR], "same engine as INS002 scoped to handbook documents; falls back to all approved documents when no handbook is ingested"),
    "INS004": row("ins", "GREEN", [I + "calendar.py", IR], "term, week, deadline, holiday and event questions from approved events; iCalendar export; integrity check; East Africa Time; natural-language windows cover today, tomorrow, this/next week, this/next month, dates, months"),
    "INS005": row("ins", "GREEN", [I + "programmes.py", IR], "programme information, structure, comparison and a catalogue audit from approved records; nothing is inferred"),
    "INS006": row("ins", "GREEN", [I + "programmes.py", IR], "unit information, transitive prerequisite chains with cycle detection, dependants, catalogue audit"),
    "INS007": row("ins", "GREEN", [I + "admissions.py", IR], "criterion-by-criterion KCSE eligibility with alternative routes and missing-information handling; guidance only, the Admissions office decides; other grade schemes are added in GRADE_SCHEMES"),
    "INS008": row("ins", "GREEN", [I + "registration.py", IR], "checklists with calendar deadlines and unit-registration validation (prerequisites, co-requisites, credit limits, core units); works from a declared profile, not the student record (BLK-INS-PORTAL for the live record)", ["BLK-INS-PORTAL"]),
    "INS009": row("ins", "GREEN", [I + "exams.py", IR], "rules, timetable lookup, clash detection and an eligibility self-check against approved rules; attendance and fee clearance are supplied by the person"),
    "INS010": row("ins", "GREEN", [I + "exams.py", IR], "exact Decimal arithmetic for weighted results, best-of components, minimum exam mark, supplementary band, required exam mark, GPA and classification"),
    "INS011": row("ins", "GREEN", [I + "fees.py", IR], "schedule totals, instalment plans that sum to the cent, refund bands, capped late fees, scholarships screening; figures come from approved fee items and policy; no student ledger (BLK-INS-PORTAL)", ["BLK-INS-PORTAL"]),
    "INS012": row("ins", "YELLOW", [I + "desks.py", I + "support.py", IR], "triage, confidential requests and a crisis response that is never stored as text; emergency contacts must be configured by the college (BLK-INS-CONTACTS); keyword triage can miss unusual wording and is never a substitute for a counsellor", ["BLK-INS-CONTACTS"]),
    "INS013": row("ins", "GREEN", [I + "desks.py", IR], "moderation sample calculator, scheme-of-work skeleton from outcomes and assessment scheme, term tasks from the calendar"),
    "INS014": row("ins", "GREEN", [I + "desks.py", I + "navigation.py", IR], "record-service requests with required details checked, fee quote and processing time from services; certificate verification against real records needs the portal (BLK-INS-PORTAL)", ["BLK-INS-PORTAL"]),
    "INS015": row("ins", "GREEN", [I + "library.py", IR], "catalogue search, reading lists, loan due dates and capped fines using college holidays, citation via the platform formatter; live circulation status needs the library system (BLK-INS-PORTAL)", ["BLK-INS-PORTAL"]),
    "INS016": row("ins", "GREEN", [I + "ict.py", I + "support.py", IR], "articles, validated decision trees, known incidents with workarounds and a credential guard that redacts passwords and codes before anything is stored"),
    "INS017": row("ins", "YELLOW", [I + "quality.py", IR], "keyword and must-have-phrase gap analysis, evidence approved by a second person, compliance with expiry, audit plan; a gap analysis is not an audit finding and can be fooled by wording"),
    "INS018": row("ins", "GREEN", [I + "reporting.py", I + "docx_min.py", IR], "reports built from platform data with sourced figures and explicit gaps for data the platform does not hold; Markdown, HTML and Word export"),
    "INS019": row("ins", "GREEN", [I + "admindocs.py", I + "docx_min.py", IR], "safe template language (no code execution), validated fields, sequential reference numbers, style checks, versioned drafts, minutes extraction, Word export"),
    "INS020": row("ins", "YELLOW", [I + "analytics.py", IR], "usage, unanswered clusters, coverage, source usage, freshness, trends and office load with small-group suppression; clustering is token overlap (no embeddings) and merges or splits some topics imperfectly"),
    "INS021": row("ins", "GREEN", [I + "faq.py", IR], "candidates from recurring well-answered questions, second-person publishing, close-match deflection, and nightly source checks that withdraw an FAQ whose record or document changed"),
    "INS022": row("ins", "YELLOW", [I + "announcements.py", IR], "pattern extraction of audience, dates, deadlines, places, amounts, contacts and actions with glossary and applicability; registry with scheduling and read receipts; extraction is regex-based and can miss unusual phrasing; only headings are translated to Kiswahili"),
    "INS023": row("ins", "GREEN", [I + "navigation.py", IR], "service dependency graph with cycle and missing-step checks, ordered paths with fees and documents, office hours with college holidays"),
    "INS024": row("ins", "GREEN", [I + "processes.py", IR], "validated process definitions with conditional routing, role enforcement, separation of duties, request-for-information, SLAs, overdue detection and statistics"),
    "INS025": row("ins", "YELLOW", [I + "decisions.py", IR], "min-max weighted scoring, constraints, dominance, one-at-a-time sensitivity, break-even weights and a seeded Monte-Carlo; the result is only as good as the scores and weights entered; the decision itself is recorded by a second person"),
}

BLACK_B6 = [
    {"id": "BLK-INS-PORTAL", "features": ["INS008", "INS011", "INS014", "INS015"], "missing": "the portal integration that exposes a student's own record (registration status, fee ledger, library loans) to SILAS",
     "implemented": "every rule, calculator, checklist and request flow; the person supplies their own figures; nothing reads student records", "activate": ["INTG module (a later batch): connect the portal API with a service account limited to the signed-in student's own record"],
     "verify": ["a student's balance and loans are read only for that student", "a request for another person's record is refused (already tested)"]},
    {"id": "BLK-INS-CONTACTS", "features": ["INS012"], "missing": "the college's real emergency and counselling contacts",
     "implemented": "the crisis response, confidential requests and referral flow", "activate": ["set config ins.emergency_contacts to a list of {name, phone}", "add office records for the Student Support Office and Dean of Students"],
     "verify": ["GET /api/v1/ins/readiness shows no blocker for INS012", "send a test crisis message as a student and check the contacts shown"]},
    {"id": "BLK-INS-DATA", "features": ["INS004", "INS005", "INS006", "INS007", "INS008", "INS009", "INS010", "INS011", "INS023", "INS024"], "missing": "the college's approved institutional data (calendar, programmes, units, fees, rules, services, processes)",
     "implemented": "the record store with approval workflow, a CSV importer with dry-run diff, templates for every kind and a readiness audit", "activate": ["export the spreadsheets, use GET /api/v1/ins/import/template/<kind>, POST /api/v1/ins/import/<kind>/apply, have a registrar approve"],
     "verify": ["GET /api/v1/ins/readiness reports ready_for_launch true"]},
    {"id": "BLK-HF-INS", "features": ["INS001"], "missing": "an enabled chat model in the model registry", "implemented": "optional re-wording of verified findings (rephrase=true) with number/date/contact validation, tested with a rejected-rewrite case",
     "activate": ["register a chat model in the models service (docs/HUGGINGFACE.md)"], "verify": ["POST /api/v1/ins/ask with rephrase=true returns rephrase.status used, not unavailable"]},
]
