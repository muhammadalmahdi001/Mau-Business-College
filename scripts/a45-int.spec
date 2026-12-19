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
