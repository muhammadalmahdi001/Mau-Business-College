model A44Topic  # A44 COL002/003/013/014/015/016/032 — a discussion topic space inside a course forum: trainer prompt, access restriction, anonymity mode, grading, rubric and retention
field forumId S
field courseId S
field title S
field prompt S?
field kind S topic
field createdById S
field pinned B false
field locked B false
field restrictedTo J
field anonymousMode S off
field graded B false
field gradeMax I 100
field dueAt D?
field rubric J
field retentionDays I?
field retentionAction S archive
field archivedAt D?
field createdAt D now
index forumId
index courseId, kind
model A44PostMeta  # A44 COL006/010/012/014 — per-post facts: topic, anonymity alias, edit count, moderator hiding
field postId S
field topicId S?
field anonymous B false
field alias S?
field editCount I 0
field editedAt D?
field hidden B false
field hiddenReason S?
field hiddenById S?
field searchText S?
unique postId
index topicId
model A44PostRevision  # A44 COL012 — every earlier body of an edited post
field postId S
field version I
field body S
field editorId S
field reason S?
field createdAt D now
unique postId, version
model A44PostAttachment  # A44 COL006 — file attached to a discussion post, checked by type and size
field postId S
field uploaderId S
field fileName S
field mimeType S
field bytes I
field url S
field createdAt D now
index postId
model A44TopicSubscription  # A44 COL008 — how a user hears about a topic: every post, daily digest or not at all
field userId S
field topicId S
field mode S all
field lastDigestAt D?
unique userId, topicId
index topicId
model A44DiscussionGrade  # A44 COL015/016 — a graded-discussion mark with per-criterion rubric scores
field topicId S
field studentUserId S
field score F
field rubricScores J
field feedback S?
field graderId S
field gradedAt D now
unique topicId, studentUserId
model A44CaseReport  # A44 COL011/029/030 — a report about a post or a person, with severity, assignee and escalation level
field kind S post
field courseId S?
field subjectType S
field subjectId S
field reporterId S
field anonymousReporter B false
field category S
field severity S normal
field detail S
field status S open
field assigneeId S?
field escalationLevel I 0
field escalatedAt D?
field resolution S?
field resolvedById S?
field resolvedAt D?
field createdAt D now
index kind, status
index subjectType, subjectId
index courseId, status
model A44Guideline  # A44 COL028/031 — conduct guideline text with a version number; learners acknowledge a version
field courseId S?
field version I
field title S
field body S
field active B true
field createdById S
field createdAt D now
index courseId, active
model A44GuidelineAck  # A44 COL031 — a user accepted a guideline version
field guidelineId S
field userId S
field ackedAt D now
unique guidelineId, userId
model A44PeerRubric  # A44 COL025 — criteria for peer feedback in a course or topic
field courseId S
field topicId S?
field title S
field criteria J
field createdById S
field createdAt D now
index courseId
model A44PeerFeedback  # A44 COL025 — one reviewer scoring one peer against a peer rubric
field rubricId S
field reviewerId S
field revieweeId S
field scores J
field comment S?
field total F
field createdAt D now
unique rubricId, reviewerId, revieweeId
model A44Group  # A44 COL018/019/020/023/033/034/035 — a collaboration group: discussion space, study group, project workspace, team activity or brainstorm
field courseId S
field kind S group
field name S
field description S?
field maxMembers I 8
field status S open
field createdById S
field assignmentId S?
field archivedAt D?
field archiveReason S?
field createdAt D now
index courseId, kind
index status
model A44GroupMember  # A44 COL020 — membership with role, status and history
field groupId S
field userId S
field role S member
field status S active
field joinedAt D now
field leftAt D?
unique groupId, userId
index userId
model A44GroupPost  # A44 COL018 — a message in a group discussion space
field groupId S
field authorId S
field body S
field postedAt D now
index groupId
model A44Contribution  # A44 COL026 — one counted contribution by a group member
field groupId S
field userId S
field kind S
field units I 1
field note S?
field refId S?
field at D now
index groupId, userId
model A44WorkItem  # A44 COL022/023 — task, note, link or shared document in a project workspace
field groupId S
field kind S task
field title S
field body S?
field url S?
field status S todo
field assigneeId S?
field dueAt D?
field createdById S
field createdAt D now
index groupId, kind
model A44Idea  # A44 COL034 — a brainstorm idea with votes and a cluster label
field groupId S
field authorId S
field text S
field cluster S?
field votes I 0
field createdAt D now
index groupId
model A44IdeaVote  # A44 COL034 — a vote on an idea, one per person
field ideaId S
field userId S
unique ideaId, userId
model A44TeamActivity  # A44 COL033 — team-based learning activity with individual, team and application phases
field courseId S
field title S
field phases J
field status S draft
field createdById S
field createdAt D now
index courseId
model A44TeamScore  # A44 COL033 — a score in one phase for a person or a team
field activityId S
field groupId S
field userId S?
field phase S
field score F
field at D now
index activityId, phase
model A44GroupAssignmentLink  # A44 COL021 — a group's submission for an assignment, who submitted and how contribution is split
field groupId S
field assignmentId S
field submittedById S?
field submissionRef S?
field shares J
field submittedAt D?
unique groupId, assignmentId
model A44Extension  # A44 EXTN001-007/020 — a registered extension: manifest, permissions, configuration, review and lifecycle state
field key S
field name S
field version S
field manifest J
field permissions J
field config J
field status S registered
field reviewVerdict S?
field reviewNotes J
field reviewedById S?
field approvedById S?
field installedAt D?
field removedAt D?
field createdById S
field createdAt D now
unique key
index status
model A44ExtensionEvent  # A44 EXTN020 — audit trail of everything done to an extension
field extensionKey S
field action S
field actorId S?
field detail J
field at D now
index extensionKey, at
model A44Integration  # A44 EXTN008 — an external system the LMS talks to
field key S
field kind S
field name S
field endpoint S?
field authMode S none
field scopes J
field status S draft
field lastCheckAt D?
field lastCheckOk B?
field createdById S
field createdAt D now
unique key
model A44ActivityType  # A44 EXTN009 — an admin-defined learning-activity type with a field schema
field key S
field label S
field fields J
field scoring S none
field active B true
field createdById S
field createdAt D now
unique key
model A44ReportDef  # A44 EXTN010 — a saved custom report definition
field name S
field entity S
field columns J
field filters J
field sortBy S?
field ownerId S
field shared B false
field createdAt D now
index ownerId
model A44Template  # A44 EXTN011/012 — course or assessment template with a schema-checked body
field kind S course
field name S
field body J
field version I 1
field active B true
field createdById S
field createdAt D now
index kind, active
model A44GradingScale  # A44 EXTN013 — grade bands and pass mark
field name S
field bands J
field passMark F 50
field isDefault B false
field createdById S
field createdAt D now
unique name
model A44PolicyValue  # A44 EXTN014 — a learning-policy setting with scope and range checking
field key S
field scope S global
field scopeId S
field value J
field updatedById S?
field updatedAt D now
unique key, scope, scopeId
model A44MetaField  # A44 EXTN015 — custom metadata field definition on a course, lesson, learner or resource
field entity S
field key S
field label S
field type S text
field options J
field required B false
field active B true
field createdAt D now
unique entity, key
model A44MetaValue  # A44 EXTN015 — value of a custom metadata field on one record
field fieldId S
field entityId S
field value J
field updatedById S?
field updatedAt D now
unique fieldId, entityId
model A44NotifTemplate  # A44 EXTN017 — editable notification wording per event and language
field event S
field locale S en
field subject S
field body S
field active B true
field updatedById S?
field updatedAt D now
unique event, locale
model A44Locale  # A44 EXTN019 — a language the platform has been prepared for, with translation coverage
field code S
field name S
field rtl B false
field decimal S .
field currency S KES
field dateFormat S dd/MM/yyyy
field status S planned
field coverage I 0
field createdAt D now
unique code
model A44Sandbox  # A44 DEV010 — an integration sandbox with its own key and seeded test data
field name S
field ownerId S
field keyHash S
field seed J
field expiresAt D
field revokedAt D?
field createdAt D now
index ownerId
model A44ErrorEvent  # A44 DEV016 — grouped server errors by fingerprint
field fingerprint S
field message S
field route S?
field stack S?
field status S open
field count I 1
field firstSeen D now
field lastSeen D now
unique fingerprint
index status, lastSeen
model A44Release  # A44 DEV024/025 — a deployed release, what it contained and whether it was rolled back
field version S
field commit S?
field notes J
field migrations J
field status S live
field deployedById S?
field deployedAt D now
field rolledBackAt D?
field rollbackReason S?
index deployedAt
model A44ApiHour  # A44 DEV029 — route traffic counted per hour: calls, errors, slow calls
field route S
field method S
field hour S
field calls I 0
field errors I 0
field slow I 0
field totalMs I 0
unique route, method, hour
index hour
model A44MobileDevice  # A44 MOB025/026 — a phone or browser that signed in: trust, integrity flags, key salt and remote wipe
field userId S
field deviceId S
field platform S
field appVersion S?
field integrityFlags J
field trusted B true
field kdfSalt S
field lockTimeoutSec I 300
field lastSeenAt D now
field revokedAt D?
field wipeRequestedAt D?
field wipeConfirmedAt D?
unique userId, deviceId
index userId
model A44ClientProbe  # A44 MOB029 — browser feature probe sent by a real device and the compatibility verdict
field platform S
field browser S
field browserMajor I
field features J
field verdict S
field missing J
field at D now
index verdict, at
model A44MobileDay  # A44 MOB030 — anonymous daily usage counters; no user ids stored
field day S
field event S
field platform S
field bucket S all
field count I 0
unique day, event, platform, bucket
