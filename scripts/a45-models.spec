model A45AiPolicy  # A45 AI071/072/073/074/100 — a global/course/assessment setting for the AI gateway (priority overrides, cache allow-list, privacy mode, abuse thresholds, latency limits)
field scope S global
field scopeId S
field key S
field value J
field updatedById S?
field updatedAt D now
unique scope,scopeId,key
model A45AiCallLog  # A45 AI052/081/087 — one row per gateway call with tokens, cost estimate, model version, latency, priority and outcome
field userId S
field role S
field feature S
field courseId S?
field assessmentId S?
field provider S
field modelId S
field priority S normal
field cached B false
field outcome S ok
field reason S?
field promptTokens I 0
field responseTokens I 0
field costEstimate F?
field latencyMs I 0
field redactions I 0
field createdAt D now
index userId,createdAt
index courseId,createdAt
index feature,createdAt
index createdAt
model A45AiCourseBudget  # A45 AI051 — monthly token and cost allowance for AI use inside one course
field courseId S
field monthlyTokens I 0
field monthlyCost F 0
field alertPct I 80
field enabled B true
field updatedById S?
field updatedAt D now
unique courseId
model A45AiBudgetAlert  # A45 AI086 — a budget crossing its warning or limit level, once per scope, month and level
field scope S
field scopeId S
field month S
field level S
field pct F 0
field message S
field acknowledgedById S?
field acknowledgedAt D?
field createdAt D now
unique scope,scopeId,month,level
index month
model A45AiCache  # A45 AI072 — a stored answer for a cache-safe request, with expiry and hit count
field cacheKey S
field feature S
field modelId S
field response S
field hits I 0
field expiresAt D
field createdAt D now
unique cacheKey
index expiresAt
model A45AiAbuseState  # A45 AI073 — strikes and the current temporary block for one user
field userId S
field strikes I 0
field blockedUntil D?
field lastReason S?
field lastStrikeAt D?
field updatedAt D now
unique userId
model A45AiAssessmentPolicy  # A45 AI076 — what AI help is allowed for one assessment (none, limited to named features, or open) and when
field assessmentId S
field mode S none
field allowedFeatures J
field windowStart D?
field windowEnd D?
field note S?
field updatedById S?
field updatedAt D now
unique assessmentId
model A45AiCourseSwitch  # A45 AI077 — a trainer switching AI on or off for a course, optionally limited to named features
field courseId S
field enabled B true
field allowedFeatures J
field note S?
field updatedById S?
field updatedAt D now
unique courseId
model A45AiGeneratedContent  # A45 AI078 — a record that a piece of content was produced by AI, with the label shown to readers
field userId S
field feature S
field callLogId S?
field contentType S text
field contentRef S?
field label S
field modelId S?
field createdAt D now
index userId,createdAt
index contentType,contentRef
model A45AiDecision  # A45 AI080 — every gateway decision (allow, deny, redact, cache, shed, failover) with the rule that made it
field callLogId S?
field userId S
field feature S
field courseId S?
field stage S
field decision S
field rule S
field detail J
field createdAt D now
index userId,createdAt
index stage,createdAt
index callLogId
model A45AiModelVersion  # A45 AI081 — each provider/model pair seen by the gateway, first and last seen, calls, and the model it replaced
field provider S
field modelId S
field firstSeenAt D now
field lastSeenAt D now
field calls I 0
field previousModelId S?
field notes S?
unique provider,modelId
model A45AiEvalCase  # A45 AI082 — a test prompt with expectations (must include, must not include, length)
field name S
field feature S
field prompt S
field systemPrompt S?
field expect J
field enabled B true
field createdById S?
field createdAt D now
unique name
model A45AiEvalRun  # A45 AI082 — one run of the evaluation suite against the active model
field startedById S?
field modelId S
field total I 0
field passed I 0
field failed I 0
field score F 0
field results J
field durationMs I 0
field createdAt D now
index createdAt
model A45AiBenchmark  # A45 AI083 — answer-quality benchmark of a model over the case set, compared with a baseline run
field name S
field modelId S
field baselineId S?
field caseCount I 0
field avgScore F 0
field avgLatencyMs I 0
field p95LatencyMs I 0
field verdict S
field detail J
field startedById S?
field createdAt D now
index modelId,createdAt
model A45AiGroundingEval  # A45 AI084 — how much of an answer is supported by the sources it was given
field userId S?
field feature S
field callLogId S?
field question S?
field answer S
field score F 0
field supportedSentences I 0
field totalSentences I 0
field citations J
field verdict S
field createdAt D now
index feature,createdAt
model A45AiProviderHealth  # A45 AI085 — a stored health reading for one AI provider (error rate, p95, circuit)
field provider S
field level S
field calls I 0
field failures I 0
field errorRate F 0
field p95Ms I 0
field circuit S?
field createdAt D now
index provider,createdAt
model A45AiLatencyBreach  # A45 AI087 — a feature/model whose p95 latency went over the limit in a window
field feature S
field modelId S
field p95Ms I 0
field thresholdMs I 0
field windowMins I 0
field samples I 0
field createdAt D now
index feature,createdAt
model A45AiResourceRule  # A45 AI092 — which role may let the AI read which kind of institutional resource
field kind S
field role S
field allowed B true
field note S?
field updatedById S?
field updatedAt D now
unique kind,role
model A45AiToolGrant  # A45 AI093 — which role may have the AI call which tool, with argument limits and whether a human must approve
field tool S
field role S
field enabled B true
field requiresApproval B false
field argRules J
field updatedById S?
field updatedAt D now
unique tool,role
model A45AiToolCall  # A45 AI093 — each tool call the AI asked for, the decision and any approval
field userId S
field role S
field tool S
field args J
field decision S
field reason S?
field approvalStatus S none
field approvedById S?
field callLogId S?
field createdAt D now
index userId,createdAt
index tool,decision
model A45AiDataAccess  # A45 AI094 — who or what the AI read on whose behalf: resource, subject, purpose, course
field userId S
field role S
field subjectUserId S?
field feature S
field resourceKind S
field resourceId S?
field purpose S
field courseId S?
field callLogId S?
field createdAt D now
index userId,createdAt
index subjectUserId,createdAt
index resourceKind,resourceId
model A45AiKillSwitch  # A45 AI100 — stops AI for everything, one feature, one provider or one course until released
field scope S
field target S
field engaged B false
field reason S?
field engagedById S?
field engagedAt D?
field releasedById S?
field releasedAt D?
field autoTripped B false
field updatedAt D now
unique scope,target
model A45AiExport  # A45 AI099 — a record of each AI usage export: who, filters, rows
field requestedById S
field filters J
field rowCount I 0
field format S csv
field createdAt D now
index requestedById,createdAt
model A45AiTrustInjectionEvent  # A45 AI057 — retrieved content that looked like instructions to the model, what was done about it
field userId S?
field context S
field sourceTitle S?
field hits J
field score I 0
field action S neutralized
field createdAt D now
index context, createdAt
model A45AiTrustAnswerConfidence  # A45 AI060 — how sure an AI answer should sound, from how well its sources support it
field messageId S?
field userId S
field score I
field level S
field wording S
field supportedRatio F 0
field sourceCount I 0
field createdAt D now
index userId, createdAt
unique messageId
model A45AiTrustHallucinationReport  # A45 AI061 — a learner or staff member says an AI answer was wrong, invented or unsupported
field reporterId S
field messageId S?
field conversationId S?
field category S
field claim S
field detail S?
field priority S normal
field status S open
field reviewerId S?
field resolution S?
field createdAt D now
field resolvedAt D?
index status, priority
index reporterId
index messageId
model A45AiTrustHistorySetting  # A45 AI062 — whether a learner's AI conversations are kept at all, and for how long
field userId S
field historyEnabled B true
field retainDays I?
field updatedAt D now
unique userId
model A45AiTrustDeletionLog  # A45 AI063 — what a learner (or admin) deleted from AI history; counts only, never content
field userId S
field actorId S
field scope S
field conversations I 0
field messages I 0
field held I 0
field createdAt D now
index userId, createdAt
model A45AiTrustRetentionPolicy  # A45 AI064 — how long AI conversations are kept per role and scope
field scope S all
field role S?
field days I
field updatedById S
field updatedAt D now
unique scope, role
model A45AiTrustConsentRequirement  # A45 AI065 — which AI features need the learner's consent first, and the current consent version
field feature S
field required B false
field version I 1
field summary S?
field updatedById S
field updatedAt D now
unique feature
model A45AiTrustConsent  # A45 AI065 — a learner's consent to (or withdrawal from) one AI feature at one version
field userId S
field feature S
field version I
field granted B
field decidedAt D now
unique userId, feature
index feature, granted
model A45AiTrustAccessPref  # A45 AI066 — how AI replies are adapted for one learner: plain language, screen-reader format, length
field userId S
field plainLanguage B false
field screenReader B false
field verbosity S normal
field readAloud B false
field largeText B false
field updatedAt D now
unique userId
model A45IntPolicyView  # A45 INT001 — a person opened a version of the academic-integrity policy
field userId S
field policyId S
field version I
field viewedAt D now
index policyId, version
index userId
model A45IntAcknowledgement  # A45 INT002 — a learner acknowledged a version of an integrity policy
field userId S
field policyId S
field version I
field statement S
field ackedAt D now
unique userId, policyId, version
index policyId, version
model A45IntResourceDeclaration  # A45 INT003 — what resources an assessment permits (open book, notes, calculators, collaboration)
field assessmentId S
field openBook B false
field resources J
field collaboration S none
field notes S?
field setById S
field updatedAt D now
unique assessmentId
model A45IntAiDeclaration  # A45 INT004 — what AI use an assessment permits and whether learners must disclose it
field assessmentId S
field level S none
field allowedUses J
field disclosureRequired B true
field notes S?
field setById S
field updatedAt D now
unique assessmentId
model A45IntStudentDeclaration  # A45 INT003/004/005 — a learner's own declaration for one assessment (resources used, AI used, originality)
field assessmentId S
field userId S
field kind S
field payload J
field statement S
field createdAt D now
unique assessmentId, userId, kind
index assessmentId, kind
model A45IntCitationCheck  # A45 INT008 — result of checking a submission's in-text citations against its reference list
field submissionId S
field userId S
field score I
field missingReferences J
field unusedReferences J
field uncitedQuotes I 0
field createdAt D now
index submissionId
model A45IntEvidence  # A45 INT011 — an item of evidence in an authorised investigation, chained by hash so tampering shows
field caseId S
field kind S
field title S
field description S
field sourceRef S?
field contentHash S
field prevHash S?
field authorisationRef S
field collectedById S
field createdAt D now
index caseId, createdAt
model A45IntResponse  # A45 INT014 — a request for a learner's explanation and the explanation they gave
field caseId S
field userId S
field kind S
field body S
field dueAt D?
field authorId S
field createdAt D now
index caseId, createdAt
model A45IntHumanReview  # A45 INT015 — a named person's review of a case before any consequential decision
field caseId S
field reviewerId S
field evidenceReviewed B false
field responseReviewed B false
field finding S
field recommendation S
field note S
field createdAt D now
index caseId
model A45IntCaseAccess  # A45 INT017 — a named person given need-to-know access to a confidential case
field caseId S
field userId S
field grantedById S
field reason S
field createdAt D now
field revokedAt D?
index caseId
index userId
model A45IntAccessLog  # A45 INT017 — who looked at a confidential case and whether they were allowed
field caseId S?
field userId S
field action S
field allowed B
field createdAt D now
index caseId, createdAt
model A45IntRepeatFlag  # A45 INT019 — a learner's repeat integrity incidents reached a tier that the policy says must be reported
field studentId S
field caseId S
field tier S
field count I
field reportedToId S?
field acknowledgedAt D?
field createdAt D now
index studentId
unique caseId
model A45IntRemediation  # A45 INT020 — an educational activity set after a case instead of, or beside, a sanction
field caseId S
field studentId S
field kind S
field title S
field dueAt D
field status S assigned
field evidence S?
field assignedById S
field completedAt D?
field verifiedById S?
field createdAt D now
index caseId
index studentId, status
model A45IntAuthenticityMeasure  # A45 INT021 — authenticity measures chosen for an assessment (oral follow-up, variants, version history…)
field assessmentId S
field measures J
field updatedById S
field updatedAt D now
unique assessmentId
model A45IntExposurePolicy  # A45 INT023 — how often one question may be shown before it is retired from live use
field questionId S
field maxExposures I 200
field windowDays I 365
field retiredAt D?
field updatedById S
field updatedAt D now
unique questionId
model A45IntExposureLog  # A45 INT023 — one showing of a question to one learner
field questionId S
field userId S
field assessmentId S?
field createdAt D now
index questionId, createdAt
index userId
model A45IntFalsePositive  # A45 INT029 — someone says an integrity flag or case was wrong; a second person reviews it
field caseId S?
field similarityCheckId S?
field reportedById S
field reason S
field status S pending
field reviewerId S?
field resolution S?
field createdAt D now
field resolvedAt D?
index status
index caseId
model A45IntReportSnapshot  # A45 INT030 — a saved integrity policy report so later periods can be compared
field periodFrom D
field periodTo D
field data J
field createdById S
field createdAt D now
index createdAt
model A45IntgSsoConfig  # A45 INTG002 — institutional identity provider (OIDC) settings; secret stored encrypted
field key S
field issuer S
field authUrl S
field tokenUrl S
field userinfoUrl S?
field clientId S
field secretEnc S?
field emailDomains J
field roleMap J
field enabled B false
field createdById S
field updatedAt D now
unique key
model A45IntgSsoLink  # A45 INTG002 — an institutional identity linked to an LMS user
field userId S
field issuer S
field subject S
field email S?
field lastLoginAt D?
field createdAt D now
unique issuer, subject
index userId
model A45IntgSsoState  # A45 INTG002 — one-time state and nonce for a sign-in round trip
field state S
field nonce S
field configKey S
field expiresAt D
field usedAt D?
field createdAt D now
unique state
model A45IntgTermSyncRun  # A45 INTG006 — one academic-term synchronisation run
field source S
field actorId S
field received I 0
field created I 0
field updated I 0
field unchanged I 0
field rejected I 0
field errors J
field payloadHash S
field createdAt D now
index source, createdAt
model A45IntgTimetableSlot  # A45 INTG007 — a teaching slot from the master timetable system
field source S
field externalId S
field courseId S?
field courseCode S?
field title S
field kind S lecture
field venue S?
field trainerUserId S?
field startsAt D
field endsAt D
field status S active
field conflicts J
field runId S?
field updatedAt D now
unique source, externalId
index startsAt
index courseId
model A45IntgTimetableRun  # A45 INTG007 — one master-timetable import
field source S
field actorId S
field received I 0
field applied I 0
field rejected I 0
field conflicts I 0
field createdAt D now
model A45IntgCompletionOutbox  # A45 INTG009 — course completions waiting to be sent to the student information system
field enrollmentId S
field studentId S
field courseId S?
field payload J
field status S pending
field attempts I 0
field nextAttemptAt D now
field lastError S?
field sentAt D?
field createdAt D now
unique enrollmentId
index status, nextAttemptAt
model A45IntgEmailLog  # A45 INTG015 — every outgoing email attempt through the integration
field actorId S
field userId S?
field toDomain S
field templateKey S
field subject S
field status S
field reason S?
field createdAt D now
index userId, createdAt
model A45IntgEmailSuppression  # A45 INTG015 — addresses that bounced or opted out
field email S
field reason S
field createdAt D now
unique email
model A45IntgSmsLog  # A45 INTG016 — every outgoing text message attempt
field actorId S
field userId S?
field msisdnTail S
field segments I 1
field status S
field reason S?
field providerRef S?
field createdAt D now
index userId, createdAt
model A45IntgSmsOptOut  # A45 INTG016 — people who asked not to receive texts
field userId S
field createdAt D now
unique userId
model A45IntgPushLog  # A45 INTG017 — every push delivery attempt
field userId S
field subscriptionId S?
field title S
field status S
field reason S?
field createdAt D now
index userId, createdAt
model A45IntgPaymentEvent  # A45 INTG018 — a payment status event from the payment provider, applied once
field provider S
field eventId S
field reference S
field invoiceId S?
field amount F
field currency S KES
field status S
field signatureOk B false
field outcome S
field note S?
field rawHash S
field createdAt D now
unique provider, eventId
index reference
model A45IntgCalendarLink  # A45 INTG022 — a calendar app a user connected to their LMS feed
field userId S
field provider S
field feedId S
field scope S all
field createdAt D now
field revokedAt D?
index userId
model A45IntgStoredDocument  # A45 INTG023 — a file held in the external document store
field provider S
field objectKey S
field ownerId S
field ownerType S
field ownerRef S
field fileName S
field mimeType S
field bytes I
field sha256 S?
field status S pending
field createdAt D now
field deletedAt D?
unique objectKey
index ownerType, ownerRef
model A45IntgVideoAsset  # A45 INTG024 — a hosted video attached to a lesson
field lessonId S
field courseId S
field provider S
field videoId S
field url S
field embedUrl S
field title S
field privacy S public
field status S active
field lastCheckAt D?
field lastCheckOk B?
field createdById S
field createdAt D now
unique lessonId, provider, videoId
index courseId
model A45IntgHelpdeskTicket  # A45 INTG026 — a support request forwarded to the external helpdesk
field localRef S
field requesterId S
field category S
field subject S
field bodyRedacted S
field status S queued
field externalId S?
field externalUrl S?
field attempts I 0
field lastError S?
field createdAt D now
field updatedAt D now
unique localRef
index requesterId
index status
model A45IntgSheetJob  # A45 INTG035 — a spreadsheet import or export
field kind S
field entity S
field actorId S
field rows I 0
field accepted I 0
field rejected I 0
field dryRun B false
field errors J
field createdAt D now
index actorId, createdAt
model A45IntgAlertRule  # A45 INTG043 — when an integration failure becomes an alert
field integrationKey S
field threshold I 3
field cooldownMin I 60
field notifyRoles J
field enabled B true
field updatedById S
field updatedAt D now
unique integrationKey
model A45IntgFailureState  # A45 INTG043 — running failure count per integration
field integrationKey S
field consecutive I 0
field lastError S?
field lastFailureAt D?
field lastAlertAt D?
field openSince D?
field resolvedAt D?
unique integrationKey
model A45IntgAlertLog  # A45 INTG043 — alerts raised
field integrationKey S
field kind S
field message S
field recipients I 0
field createdAt D now
index integrationKey, createdAt
model A45IntgTestEnv  # A45 INTG049 — an integration test environment with fake providers, built on the sandbox
field name S
field ownerId S
field sandboxId S?
field mode S fake
field overrides J
field expiresAt D
field revokedAt D?
field createdAt D now
index ownerId
model A45IntgTestRun  # A45 INTG049 — result of one provider check in a test environment
field envId S
field provider S
field ok B
field detail S
field durationMs I 0
field createdAt D now
index envId, createdAt
model A45TstRun  # A45 TST007-TST040 — a recorded run of one test pack (CI, manual or self-check) with counts and failures
field packCode S
field source S manual
field tests I 0
field passed I 0
field failed I 0
field skipped I 0
field durationMs I 0
field failures J
field recordedById S
field createdAt D now
index packCode,createdAt
model A45TstFinding  # A45 TST007/016/021/033-035 — a problem a pack's checks found at request time, kept until someone resolves it
field packCode S
field rule S
field subject S
field detail S
field status S open
field resolvedById S?
field resolvedAt D?
field createdAt D now
index packCode,status
