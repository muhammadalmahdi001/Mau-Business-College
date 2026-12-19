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
