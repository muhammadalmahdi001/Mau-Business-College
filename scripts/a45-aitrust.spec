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
