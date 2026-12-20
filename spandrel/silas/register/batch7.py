"""Batch-7 implementation status: the SEC module (SEC001-SEC030, ``sec`` microservice) and the INTG module (INTG001-INTG025, ``intg`` microservice), plus the batch-6 INS carry-overs
(session memory, escalation, flood control, starter pack, global search, CSV export, portal record answers).

Status vocabulary as in batch1.py.  SEC detectors (sensitive data, prompt injection, malicious documents, output validation) are *rules with measured test corpora*, not models: they are YELLOW because
they will miss what the rules do not describe.  INTG is YELLOW wherever it depends on the real portal's field names: every sync, webhook and record call is tested against a mock portal that follows
the contract written in the code, and the contract must be confirmed with the college's portal vendor (BLK-INTG-PORTAL-CONTRACT).
"""
S, SR, IN, IR = "silas/sec/", "silas/api/routes_sec.py", "silas/intg/", "silas/api/routes_intg.py"


def row(service, status, files, limitation, missing=(), ui=False):
    return (service, status, list(files), limitation, list(missing), ui)


def sec(status, files, limitation, ui=False):
    return row("sec", status, [S + f for f in files] + [SR], limitation, (), ui)


def intg(status, files, limitation, ui=False, missing=()):
    return row("intg", status, [IN + f for f in files] + [IR], limitation, missing, ui)


CONTRACT = ["BLK-INTG-PORTAL-CONTRACT"]
B7 = {
    "SEC001": sec("GREEN", ["authn.py"], "token revocation (per token and per person), lockout with growing pauses, scrypt-hashed service-account secrets shown once, IP allow-lists, expiry; MFA is not implemented"),
    "SEC002": sec("GREEN", ["rbac.py"], "custom roles inherit a base role with extra grants and denies; nobody can grant what they do not hold"),
    "SEC003": sec("GREEN", ["rbac.py"], "per-person grants and denies with expiry, deny always wins, separation-of-duties rules, access review; applied to every request through the gateway"),
    "SEC004": sec("GREEN", ["isolation.py"], "registry of owner columns per table with row and SQL-scope helpers and a coverage report; enforcement stays in each module's queries, this is the independent check"),
    "SEC005": sec("GREEN", ["isolation.py"], "staff-only tables registry and an exposure report showing which roles can read them"),
    "SEC006": sec("GREEN", ["detect.py"], "built-in and per-tenant classification of tables, columns, record kinds and document types; sampling audit finds content more sensitive than its label", True),
    "SEC007": sec("YELLOW", ["detect.py"], "validated patterns (Luhn cards, Kenyan IDs with context, KRA PIN, phones, M-Pesa codes, credentials) plus keyword evidence for Data Protection Act special categories; free-form personal facts are missed"),
    "SEC008": sec("YELLOW", ["protect.py", "detect.py"], "pseudonymise/restore, destination clearance, field minimisation, row masking; depends on SEC007 detection quality"),
    "SEC009": sec("YELLOW", ["injection.py"], "weighted rule scoring with Unicode folding, zero-width and base64/ROT13 decoding; trusted-source discount; a determined attacker can phrase around rules, so tool permissions (SEC013) remain the real limit"),
    "SEC010": sec("YELLOW", ["injection.py"], "magic-byte and extension checks, Office macros/ActiveX/DDE/remote templates, PDF JavaScript/Launch, zip bombs and traversal, HTML/CSV active content; not an antivirus engine"),
    "SEC011": sec("GREEN", ["injection.py"], "nonce-tagged boundaries that content cannot forge, role-marker and image-link neutralisation, quarantine with release/destroy"),
    "SEC012": sec("YELLOW", ["guard.py"], "secrets, foreign personal data, system-prompt leakage, active markup, exfiltration links and ungrounded figures; allow/warn/redact/block by institution mode"),
    "SEC013": sec("GREEN", ["guard.py", "install.py"], "per-tool policy (roles, argument rules, budget, taint, approval) wired into the agent engine's tool gate; decisions stored with an argument hash, never the arguments"),
    "SEC014": sec("GREEN", ["secrets.py"], "versioned data-encryption keys under the platform master key, rotation and re-encryption of vault secrets, provider-key audit; provider keys themselves still use the master key directly"),
    "SEC015": sec("GREEN", ["secrets.py"], "encrypted vault, purpose-required reads, access log, rotation/expiry tracking, configuration scan for plaintext secrets; values are never returned by any route"),
    "SEC016": sec("GREEN", ["auditing.py"], "search, verify chain, formula-safe CSV export, summaries and coverage over the hash-chained audit log; reading it is audited"),
    "SEC017": sec("GREEN", ["auditing.py", "install.py"], "de-duplicated alerts with lifecycle; usage spikes against a baseline, denial bursts, injection bursts, bulk exports, off-hours admin, login failures, broken audit chain"),
    "SEC018": sec("GREEN", ["retention.py"], "validated policies (never audit log, users or security tables), tenant condition, dry-run plan, legal holds; nothing runs until a policy is enabled", True),
    "SEC019": sec("GREEN", ["retention.py"], "request, hold check, approval by a second person, execution through the privacy hub, certificate of counts; due dates and overdue alerts", True),
    "SEC020": sec("GREEN", ["retention.py"], "versioned purposes, append-only ledger, re-consent when wording changes, require() for other modules, coverage", True),
    "SEC021": sec("GREEN", ["policy.py"], "versioned policies, second-person publishing, acceptance tracking and an enforcement gate", True),
    "SEC022": sec("GREEN", ["policy.py"], "per-provider data-handling record (region, retention, training, DPA, sub-processors, ceiling), classification gate and audit; the college must fill in each provider's real terms"),
    "SEC023": sec("GREEN", ["incidents.py"], "lifecycle, timeline, playbooks, 72-hour notification deadline, closing rules; whether to notify the Commissioner remains a human decision", True),
    "SEC024": sec("GREEN", ["securitytest.py"], "built-in attack and benign corpora for each detector, custom cases, stored runs and regression comparison"),
    "SEC025": sec("YELLOW", ["compliance.py"], "18 Data Protection Act 2019 controls scored from platform evidence; a self-assessment that supports a lawyer or DPO, not a certificate", True),
    "SEC026": sec("GREEN", ["auditing.py"], "prompts stored encrypted; owner reads freely; others need sec.prompts.read, a written reason and get a redacted view; every view logged and visible to the person", True),
    "SEC027": sec("GREEN", ["compliance.py"], "chunked encrypted backups, checksum, verify by decrypt-and-open, admin-only download, prune, folder audit for plain copies; restore is a documented manual step"),
    "SEC028": sec("YELLOW", ["isolation.py"], "18 probes run on a scratch in-memory instance through the real services; covers chat, INS, knowledge, security and privacy - not yet every module"),
    "SEC029": sec("GREEN", ["governance.py"], "register with risk assessment, DPIA requirement, second-person approval and review dates", True),
    "SEC030": sec("GREEN", ["governance.py"], "oversight rules, review queue with SLA, reviewer must outrank and differ from the requester; modules call require()/is_cleared() - decisions, record approval, agent write tools, erasure and powerful role grants are now wired too (opt-in rules, batch 8)", True),
    "INTG001": intg("YELLOW", ["connectors.py", "audit.py"], "connector registry, bearer/API-key/basic/HMAC auth, retries with Retry-After, circuit breaker, SSRF guard, no redirects; endpoint names default to a conventional layout", missing=CONTRACT),
    "INTG002": intg("YELLOW", ["connectors.py"], "same transport for the LMS; content, courses and resources endpoints are configurable", missing=CONTRACT),
    "INTG003": intg("YELLOW", ["sso.py"], "HS256/RS256 assertions, rotation keys, jti replay protection, role map to SILAS and custom roles, sessions, back-channel logout; portal must send the documented claims", missing=CONTRACT),
    "INTG004": intg("YELLOW", ["sync.py"], "incremental or full sync, dry run, checksums, mass-deactivation guard, never deletes people", missing=CONTRACT),
    "INTG005": intg("YELLOW", ["sync.py"], "allow-listed academic fields only (IDs, phones and dates of birth are dropped), admission-number validation, feeds the INS declared profile", True, CONTRACT),
    "INTG006": intg("YELLOW", ["sync.py"], "trainer profile with units taught", missing=CONTRACT),
    "INTG007": intg("YELLOW", ["sync.py"], "staff profile", missing=CONTRACT),
    "INTG008": intg("YELLOW", ["sync.py"], "never grants admin, ceiling role, last-admin protection, lowering a role ends sessions, every change logged", missing=CONTRACT),
    "INTG009": intg("YELLOW", ["academic.py"], "courses arrive as drafts submitted for approval, never live; invalid rows reported", missing=CONTRACT),
    "INTG010": intg("YELLOW", ["academic.py"], "programmes with duration and level normalisation, as approval drafts", missing=CONTRACT),
    "INTG011": intg("YELLOW", ["academic.py"], "LMS lessons become knowledge documents after an injection scan; hostile content is quarantined; changes version the document", missing=CONTRACT),
    "INTG012": intg("YELLOW", ["academic.py"], "resource index with link validation and search", missing=CONTRACT),
    "INTG013": intg("YELLOW", ["academic.py"], "calendar entries categorised and submitted for approval", missing=CONTRACT),
    "INTG014": intg("YELLOW", ["academic.py"], "timetable with venue/trainer/group clash detection, my timetable, next class, free rooms, iCalendar", True, CONTRACT),
    "INTG015": intg("YELLOW", ["support.py", "outbox.py"], "requests forwarded through the outbox with identifiers masked; confidential requests never forwarded without an officer reason; status flows back by webhook or polling", missing=CONTRACT),
    "INTG016": intg("YELLOW", ["records.py"], "own fees, library and registration only, with consent, minimised, cached two minutes, stale-marked fallback; answers 'how much do I owe' inside the assistant (closes BLK-INS-PORTAL once the portal contract is confirmed)", True, CONTRACT),
    "INTG017": intg("GREEN", ["notify.py"], "in-app and outbox channels, opt-outs, quiet hours for SMS, dedupe, templates, receipts, bulk above 100 needs human clearance", True),
    "INTG018": intg("GREEN", ["reporting.py"], "aggregate activity report, small groups folded away, no text or identifiers; push to the portal through the outbox"),
    "INTG019": intg("GREEN", ["reporting.py"], "aggregate usage report by module, role, programme and hour; reach against enrolment"),
    "INTG020": intg("GREEN", ["health.py"], "probes, uptime and latency percentiles, SLO flags, alert after three failures that resolves on recovery", True),
    "INTG021": intg("YELLOW", ["signing.py"], "service-account tokens (SEC001) and HMAC-signed requests with skew and replay checks; the portal must implement the signing scheme described in signing.py", missing=CONTRACT),
    "INTG022": intg("GREEN", ["versions.py"], "version registry, header/Accept negotiation, deprecation headers, v1 to v2 adapters, usage per client"),
    "INTG023": intg("YELLOW", ["webhooks.py"], "signed, idempotent, routed, retried, dead-lettered, stale-event skipping, unknown types ignored; event names are the ones in webhooks.ROUTES", missing=CONTRACT),
    "INTG024": intg("GREEN", ["outbox.py"], "outbox with back-off, circuit-aware deferral, dead letters, retry/discard, crash recovery, degraded-mode report"),
    "INTG025": intg("GREEN", ["audit.py"], "hash-chained cross-system log with correlation-id traces, verification and CSV export; no payload values"),
}

BLACK_B7 = [
    {"id": "BLK-INTG-PORTAL-CONTRACT", "features": [c for c, r in B7.items() if "BLK-INTG-PORTAL-CONTRACT" in r[4]],
     "missing": "the real MAU/KVBDTC portal and LMS API: base URLs, credentials, and the exact field names and event types they use",
     "implemented": "every sync, webhook, SSO and record call, written against a documented contract and tested against a mock portal that follows it (tests/mock_portal.py)",
     "activate": ["PUT /api/v1/intg/connectors/<name> for portal, lms, library, helpdesk and notifier with the real base URL and secret", "map differing field names in the engines' normalise/pick calls or via the API version adapters",
                  "run each sync with dry_run first and read the sample", "set the portal's SSO secret (SILAS_PORTAL_SSO_SECRET) and signing secret"],
     "verify": ["GET /api/v1/intg/health shows each connector healthy", "a dry run of the users sync lists the expected people", "a student with consent can ask 'how much do I owe' and gets their own balance"]},
]
