model A46AiApproval  # A46 AI095/AI096 — an AI draft waiting for a human reviewer; nothing reaches learners until status is approved
field kind S content
field code S
field contentType S
field contentRef S?
field courseId S?
field forUserId S?
field title S
field draft J
field status S draft
field requestedById S
field reviewerId S?
field note S?
field disclosure S?
field appliedRef S?
field createdAt D now
field decidedAt D?
index status,kind
index courseId,status
index requestedById
model A46AiGeneration  # A46 AI — one row per generator run: who asked, what for, whether the answer parsed, and where the draft went
field code S
field userId S
field courseId S?
field outcome S
field reason S?
field promptChars I 0
field responseChars I 0
field problems J
field approvalId S?
field sourcesUsed I 0
field sourcesDropped I 0
field createdAt D now
index code,createdAt
index userId,createdAt
model A46AiContent  # A46 AI — approved AI-assisted learning content (flashcards, glossary, summaries, comparisons, worked examples, notes, translations) published for a course
field kind S
field courseId S
field title S
field lang S en
field payload J
field approvalId S?
field publishedById S
field status S published
field createdAt D now
index courseId,kind,status
index approvalId
model A46AdaptiveState  # A46 AI019 — one learner's estimated ability on one topic, moved after every answer
field userId S
field courseId S
field topic S
field rating F 1000
field attempts I 0
field streak I 0
field updatedAt D now
unique userId,courseId,topic
index courseId,topic
model A46AiRecommendation  # A46 AI016/AI018 — a suggested next activity or learning resource for a learner, with the reason and what the learner did with it
field userId S
field courseId S
field kind S
field itemType S
field itemRef S
field title S
field score F 0
field reason S
field status S open
field createdAt D now
field respondedAt D?
index userId,courseId,status
unique userId,courseId,kind,itemType,itemRef
model A46SearchLog  # A46 AI002 — a course-content search: what was asked, how many results, which was opened
field userId S
field courseId S
field query S
field resultCount I 0
field openedType S?
field openedRef S?
field createdAt D now
index courseId,createdAt
index userId,createdAt
model A46ContentTag  # A46 AI038 — a tag suggested for a lesson, question or resource, accepted or rejected by a person
field courseId S
field targetType S
field targetRef S
field tag S
field source S rules
field confidence F 0
field status S suggested
field decidedById S?
field createdAt D now
unique targetType,targetRef,tag
index courseId,status
model A46DuplicateFinding  # A46 AI039 — two pieces of course content that are close to identical
field courseId S?
field aType S
field aRef S
field bType S
field bRef S
field similarity F
field status S open
field decidedById S?
field note S?
field createdAt D now
unique aType,aRef,bType,bRef
index status,similarity
model A46ContentFinding  # A46 AI040/AI041 — an accessibility or quality problem found in a piece of content
field source S
field courseId S?
field targetType S
field targetRef S
field rule S
field severity S warning
field detail S
field status S open
field resolvedById S?
field createdAt D now
index source,status
index targetType,targetRef
model A46ResourceMeta  # A46 AI037 — title, keywords, reading level, language and length pulled from a resource and confirmed by a person
field targetType S
field targetRef S
field courseId S?
field meta J
field status S suggested
field decidedById S?
field createdAt D now
unique targetType,targetRef
model A46QuestionClass  # A46 AI043 — a question's Bloom level, difficulty and topic as suggested by rules or AI and confirmed by a person
field questionId S
field bloom S
field difficulty S
field topic S?
field confidence F 0
field source S rules
field status S suggested
field decidedById S?
field createdAt D now
unique questionId
index status
model A46FairnessRun  # A46 AI088 — a comparison of outcomes between groups with the ratio, the gap and a verdict
field scope S
field courseId S?
field metric S
field groupBy S
field result J
field verdict S
field createdById S
field createdAt D now
index scope,createdAt
model A46SupportReply  # A46 AI042 — a drafted reply to a student's support question, grounded in support articles, with an escalation path
field userId S
field question S
field reply S
field sources J
field confidence F 0
field status S drafted
field escalatedTo S?
field reviewerId S?
field createdAt D now
index userId,createdAt
index status
model A46FaqSearch  # A46 AI097 — a student's FAQ search, the best match and whether it helped
field userId S?
field query S
field lang S en
field hits I 0
field topArticleId S?
field helpful B?
field createdAt D now
index createdAt
model A46Transcript  # A46 AI022 — the timed text of an audio or video lesson
field courseId S
field mediaRef S
field lang S en
field segments J
field source S provider
field status S draft
field reviewedById S?
field createdById S
field createdAt D now
index courseId,mediaRef
model A46Caption  # A46 AI023 — a caption file (WebVTT or SRT) built from a transcript
field transcriptId S
field format S vtt
field lang S en
field body S
field wordsPerMinute F 0
field problems J
field status S draft
field createdAt D now
index transcriptId
model A46LanguagePref  # A46 AI098 — a person's preferred language for AI help and whether answers are checked by a human
field userId S
field lang S en
field secondary S?
field updatedAt D now
unique userId
model A46EvidenceBundle  # A46 AI033 — a student's evidence for one competency, grouped and checked for gaps
field studentId S
field competencyId S
field bundle J
field verdict S
field createdById S
field createdAt D now
index studentId,competencyId
model A46CoverageRun  # A46 AI036 — how well a course's lessons and questions cover its learning outcomes
field courseId S
field result J
field coveragePct F
field createdById S
field createdAt D now
index courseId,createdAt
model A46AltExplanation  # A46 AI089 — one alternative explanation shown to a learner, in a named style, and whether it helped
field userId S
field courseId S
field topic S
field style S
field text S
field helpful B?
field createdAt D now
index userId,courseId,topic
model A46ProctorPolicy  # A46 INT026 — what a proctored sitting may collect, how long it is kept and who may watch it back
field assessmentId S
field captureVideo B false
field captureAudio B false
field captureScreen B false
field captureKeystrokes B false
field required B false
field allowedBrowsers J
field browserKeys J
field retentionDays I 30
field viewerRoles J
field version I 1
field updatedById S
field updatedAt D now
unique assessmentId
model A46ProctorConsentText  # A46 INT027 — a numbered version of the proctoring notice a learner must accept
field assessmentId S
field version I
field body S
field active B true
field createdById S
field createdAt D now
unique assessmentId,version
model A46ProctorConsent  # A46 INT027 — a learner's acceptance of one version of the proctoring notice for one assessment
field userId S
field assessmentId S
field version I
field acceptedAt D now
field ipAddress S?
field withdrawnAt D?
unique userId,assessmentId,version
index assessmentId
model A46ProctorSession  # A46 INT024 — one launch of an authorised examination browser and what came back
field assessmentId S
field userId S
field jti S
field status S issued
field browserOk B?
field browserName S?
field expiresAt D
field launchedAt D?
field resultAt D?
field result J?
field createdAt D now
unique jti
index assessmentId,userId
model A46ProctorViewLog  # A46 INT026 — every time a proctoring recording or flag was opened, allowed or refused
field sessionId S
field userId S
field action S
field allowed B
field createdAt D now
index sessionId
model A46ProctorAlt  # A46 INT028 — a request for an arrangement that replaces proctoring, who decided it and what was arranged
field assessmentId S
field userId S
field kind S
field reason S
field status S requested
field deciderId S?
field decisionNote S?
field arrangement J?
field accommodationId S?
field createdAt D now
field decidedAt D?
index assessmentId,status
index userId
model A46LtiTool  # A46 INTG031 — an external LTI 1.3 tool registered with this LMS
field name S
field clientId S
field loginUrl S
field redirectUris J
field jwksUrl S?
field publicKeyPem S?
field deploymentId S 1
field status S active
field createdById S
field createdAt D now
unique clientId
model A46LtiKey  # A46 INTG031 — the LMS's own signing keys for LTI messages (published as a key set)
field kid S
field publicPem S
field privatePem S
field active B true
field createdAt D now
unique kid
model A46LtiLaunch  # A46 INTG031 — one launch of a tool: the login state and nonce, used once
field toolId S
field userId S
field courseId S?
field state S
field nonce S
field messageType S LtiResourceLinkRequest
field status S started
field expiresAt D
field usedAt D?
field createdAt D now
unique state
index toolId,userId
model A46PackageJob  # A46 INTG032/INTG033 — a QTI or Common Cartridge import or export run with its counts and problems
field kind S
field direction S
field unitId S?
field courseId S?
field userId S
field status S done
field counts J
field problems J
field createdAt D now
index kind,createdAt
model A46ToolRegistry  # A46 INTG028 — an external learning tool the institution uses, by standard (LTI, xAPI, cmi5)
field name S
field standard S
field version S?
field launchUrl S
field endpointUrl S?
field authMode S none
field courseIds J
field status S active
field notes S?
field createdById S
field createdAt D now
index standard,status
model A46ToolLaunchLog  # A46 INTG028 — a launch of a registered tool by a learner or staff member
field toolId S
field userId S
field courseId S?
field outcome S
field detail S?
field createdAt D now
index toolId,createdAt
model A46ExtAssessSource  # A46 INTG027 — an external assessment system allowed to send results, with its signing secret
field name S
field secretHash S
field status S active
field createdById S
field createdAt D now
unique name
model A46ExtAssessResult  # A46 INTG027 — one result received from an external assessment system, imported once however often it is sent
field sourceId S
field externalId S
field studentRef S
field unitId S?
field score F
field maxScore F
field status S received
field payload J
field reviewedById S?
field receivedAt D now
unique sourceId,externalId
index status
model A46LabProvider  # A46 INTG012 — a virtual ICT laboratory provider with its launch address and secret
field name S
field launchUrl S
field secretEnv S
field status S active
field createdById S
field createdAt D now
unique name
model A46LabSession  # A46 INTG012 — a learner's lab sitting from launch to end
field providerId S
field userId S
field courseId S?
field labRef S
field status S launched
field jti S
field startedAt D now
field endedAt D?
field result J?
index userId,status
unique jti
model A46UatResult  # A46 TST039 — a tester's result for one user-acceptance scenario
field scenarioId S
field testerId S
field role S
field outcome S
field note S?
field createdAt D now
index scenarioId,createdAt
