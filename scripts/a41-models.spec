model SearchIndexEntry  # A41 SRCH014 — one searchable row per course, lesson, assignment, discussion post, glossary term, library item
field kind S
field refId S
field courseId S?
field unitId S?
field title S
field body S
field keywords S
field visibility S enrolled
field weightHint F 1
field updatedAt D now
unique kind, refId
index courseId
index kind, visibility

model SearchIndexRun  # A41 SRCH015 — each index refresh with counts and time
field mode S
field indexed I 0
field removed I 0
field durationMs I 0
field error S?
field startedAt D now
index startedAt

model GlossaryTerm  # A41 SRCH007 — course glossary
field courseId S?
field term S
field definition S
field aliases J
field createdById S
field createdAt D now
index courseId
index term

model SearchSynonymGroup  # A41 SRCH012 — editable synonym groups
field terms J
field note S?
field active B true
field createdById S
field createdAt D now

model SearchRelevanceSetting  # A41 SRCH016 — per-kind weights editors can tune
field kind S
field weight F 1
field titleBoost F 3
field recencyDays I 0
field updatedById S
field updatedAt D now
unique kind

model SearchHistoryEntry  # A41 SRCH019 — a person's own recent searches
field userId S
field term S
field createdAt D now
index userId, createdAt

model SearchHistoryPref  # A41 SRCH019 — pause or clear history
field userId S
field paused B false
field updatedAt D now
unique userId

model SearchHealthCheck  # A41 SRCH025 — one probe of the search service
field status S
field latencyMs I 0
field indexedCount I 0
field staleCount I 0
field detail J
field checkedAt D now
index checkedAt

model WellbeingResource  # A41 WEL003/4/5/14/15 — study skills, time management, exam preparation, guides, services
field kind S
field title S
field summary S
field body S?
field url S?
field tags J
field audience S all
field published B true
field sortOrder I 0
field createdById S
field createdAt D now
field updatedAt D now
index kind, published

model WellbeingResourceView  # A41 WEL014 — which resources students open
field resourceId S
field userId S
field helpful B?
field createdAt D now
index resourceId

model AcademicDifficultyReport  # A41 WEL002 — a student reports struggling in a course
field studentId S
field courseId S?
field category S
field severity S medium
field description S
field status S open
field handledById S?
field response S?
field createdAt D now
field resolvedAt D?
index studentId
index status, createdAt

model LearningBarrierReport  # A41 WEL010 — something outside the course that blocks learning
field studentId S
field barrier S
field description S
field confidential B true
field status S open
field handledById S?
field createdAt D now
field resolvedAt D?
index studentId
index status

model SupportMessage  # A41 WEL008 — private two-way messages between a student and support staff
field threadStudentId S
field authorUserId S
field authorRole S
field body S
field subjectKind S?
field subjectId S?
field readAt D?
field createdAt D now
index threadStudentId, createdAt

model SupportConfidentiality  # A41 WEL009 — who may see a support record
field subjectKind S
field subjectId S
field level S restricted
field reason S
field setById S
field createdAt D now
unique subjectKind, subjectId

model InterventionOutcomeReview  # A41 WEL013 — review of whether an intervention worked
field interventionId S
field reviewerId S
field result S
field evidence S
field followUpAt D?
field createdAt D now
index interventionId

model SupportEscalation  # A41 WEL016 — a case moved up to a senior role
field subjectKind S
field subjectId S
field level I 1
field toRole S
field reason S
field status S open
field raisedById S
field resolvedById S?
field resolution S?
field createdAt D now
field resolvedAt D?
index status, toRole

model SupportReminder  # A41 WEL017 — reminder to a student about a learning-support step
field studentUserId S
field kind S
field title S
field message S
field dueAt D
field sentAt D?
field cancelledAt D?
field createdById S
field createdAt D now
index dueAt, sentAt

model SupportSatisfaction  # A41 WEL018 — student rating of support received
field studentId S
field subjectKind S
field subjectId S
field rating I
field comment S?
field createdAt D now
unique studentId, subjectKind, subjectId

model PortfolioSection  # A41 PORT002 — course-based sections of a student's portfolio
field studentId S
field courseId S
field title S
field sortOrder I 0
field createdAt D now
unique studentId, courseId, title
index studentId

model PortfolioSectionItem  # A41 PORT002 — item placed in a section
field sectionId S
field itemId S
field sortOrder I 0
field addedAt D now
unique sectionId, itemId

model PortfolioTag  # A41 PORT006
field itemId S
field tag S
field createdById S
field createdAt D now
unique itemId, tag
index tag

model PortfolioOutcomeMap  # A41 PORT007 — which learning outcome an item evidences
field itemId S
field outcomeId S
field note S?
field mappedById S
field createdAt D now
unique itemId, outcomeId

model PortfolioItemVersion  # A41 PORT008
field itemId S
field version I
field title S
field description S?
field linkUrl S?
field fileAssetIds J
field changedById S
field createdAt D now
unique itemId, version

model PortfolioFeedback  # A41 PORT010/011 — trainer and assessor comments
field itemId S
field authorUserId S
field authorKind S
field body S
field verdict S?
field createdAt D now
index itemId

model PortfolioVisibility  # A41 PORT013
field itemId S
field level S private
field updatedById S
field updatedAt D now
unique itemId

model PortfolioShare  # A41 PORT015 — time-limited share with a named reviewer
field studentId S
field reviewerUserId S
field tokenHash S
field itemIds J
field expiresAt D
field revokedAt D?
field lastViewedAt D?
field createdAt D now
unique tokenHash
index studentId

model PortfolioTemplate  # A41 PORT018
field name S
field courseId S?
field description S?
field sections J
field active B true
field createdById S
field createdAt D now

model PortfolioArchive  # A41 PORT019
field studentId S
field courseId S?
field snapshot J
field reason S
field archivedById S
field restoredAt D?
field createdAt D now
index studentId

model PortfolioAccessLog  # A41 PORT020
field studentId S
field itemId S?
field viewerUserId S
field viewerRole S
field via S
field action S
field createdAt D now
index studentId, createdAt

model PointEvent  # A41 GAM001 — ledger of learning points
field studentId S
field courseId S?
field source S
field sourceRef S
field points I
field reason S
field createdAt D now
unique studentId, source, sourceRef
index studentId, createdAt
index courseId

model GamificationRule  # A41 GAM011 — trainer-set point rules per course
field courseId S?
field trigger S
field points I
field dailyCap I 0
field active B true
field createdById S
field createdAt D now
unique courseId, trigger

model GamificationConfig  # A41 GAM020 — switches per course or institution
field scope S
field enabled B true
field pointsEnabled B true
field streaksEnabled B true
field challengesEnabled B true
field leaderboardsEnabled B false
field celebrationsEnabled B true
field settings J
field updatedById S
field updatedAt D now
unique scope

model LearningStreak  # A41 GAM003
field studentId S
field current I 0
field longest I 0
field lastActiveDay S?
field freezesLeft I 1
field updatedAt D now
unique studentId

model LearningChallenge  # A41 GAM004 — optional challenges
field courseId S?
field title S
field description S
field metric S
field target I
field rewardPoints I 10
field startsAt D
field endsAt D
field active B true
field createdById S
field createdAt D now
index courseId, active

model ChallengeParticipation  # A41 GAM004
field challengeId S
field studentId S
field progress I 0
field joinedAt D now
field completedAt D?
unique challengeId, studentId

model AchievementMilestone  # A41 GAM005/GAM006 — revision and competency milestones
field kind S
field courseId S?
field title S
field threshold I
field rewardPoints I 5
field active B true
field createdById S
field createdAt D now
index kind, active

model MilestoneReached  # A41 GAM005/GAM006
field milestoneId S
field studentId S
field reachedAt D now
unique milestoneId, studentId

model CelebrationEvent  # A41 GAM007
field studentId S
field kind S
field title S
field message S
field seenAt D?
field createdAt D now
index studentId, seenAt

model AchievementGoal  # A41 GAM008 — a goal the student sets
field studentId S
field title S
field metric S
field target I
field baseline I 0
field deadline D?
field status S active
field achievedAt D?
field createdAt D now
index studentId, status

model LeaderboardPreference  # A41 GAM009/GAM015
field studentId S
field optedIn B false
field alias S?
field showPoints B true
field updatedAt D now
unique studentId

model GamificationPreference  # A41 GAM014/GAM016
field studentId S
field hideAll B false
field reduceMotion B false
field muteCelebrations B false
field hideLeaderboards B false
field cooperativeOnly B false
field updatedAt D now
unique studentId

model GamificationAbuseFlag  # A41 GAM019
field studentId S
field rule S
field detail J
field createdAt D now
field reviewedById S?
field reviewedAt D?
index studentId
index reviewedAt

model ReleaseRecord  # A41 REL008 — one row per release version
field version S
field channel S stable
field status S draft
field commitSha S?
field summary S
field migrationNames J
field createdById S
field createdAt D now
field deployedAt D?
unique version

model ReleaseNoteEntry  # A41 REL009
field releaseId S
field category S
field text S
field audience S staff
field createdById S
field createdAt D now
index releaseId

model ReleaseApproval  # A41 REL018 — two-person approval
field releaseId S
field approverId S
field approverRole S
field decision S
field comment S?
field createdAt D now
unique releaseId, approverId

model EnvironmentDeployment  # A41 REL002/REL003 — deployment gate and record per environment
field environment S
field releaseId S
field status S requested
field checks J
field requestedById S
field requestedAt D now
field finishedAt D?
field note S?
index environment, requestedAt
index releaseId

model EnvironmentSecretRegister  # A41 REL005 — names and fingerprints only, never values
field environment S
field keyName S
field required B true
field fingerprint S?
field rotatedAt D?
field registeredById S
field createdAt D now
unique environment, keyName

model MigrationDeploymentRun  # A41 REL007
field environment S
field releaseId S?
field pendingNames J
field appliedNames J
field status S
field dryRun B true
field error S?
field startedById S
field startedAt D now
field finishedAt D?
index startedAt

model RollbackPlan  # A41 REL010
field releaseId S
field targetVersion S
field steps J
field databaseSafe B true
field risk S low
field createdById S
field rehearsedAt D?
field createdAt D now
index releaseId

model SmokeTestRun  # A41 REL012
field environment S
field releaseId S?
field baseUrl S
field checks J
field passed B
field durationMs I 0
field runById S
field createdAt D now
index environment, createdAt

model DeploymentAuditEntry  # A41 REL013 — append-only, hash chained
field seq I
field actorId S?
field action S
field releaseId S?
field environment S?
field detail J
field prevHash S
field hash S
field createdAt D now
unique seq

model ReleaseRollout  # A41 REL014 — staged percentage rollout of a feature flag
field flagKey S
field releaseId S?
field stages J
field currentStage I 0
field status S running
field haltedReason S?
field updatedById S
field createdAt D now
field updatedAt D now
index flagKey

model MaintenanceWindowMeta  # A41 REL015 — plan details for a maintenance window
field windowId S
field kind S planned
field scope J
field owner S
field rollbackNote S?
field status S scheduled
field closingNote S?
field closedAt D?
field createdAt D now
unique windowId

model MaintenanceNoticeLog  # A41 REL016 — which downtime notices were sent
field windowId S
field kind S
field recipients I 0
field sentAt D now
unique windowId, kind

model DependencyUpdatePlan  # A41 REL019
field packageName S
field area S
field currentVersion S
field targetVersion S
field bump S
field risk S low
field status S proposed
field advisory S?
field testedAt D?
field decidedById S?
field note S?
field createdAt D now
index status
unique area, packageName, targetVersion

model IncidentRollback  # A41 REL020 — emergency rollback in production
field releaseId S
field incidentRef S
field fromVersion S
field toVersion S
field reason S
field severity S high
field status S requested
field requestedById S
field approvedById S?
field verification J
field requestedAt D now
field completedAt D?
index status

model AnalyticsRetentionRun  # A41 ANA044
field policy J
field cutoffs J
field removed J
field dryRun B true
field actorId S
field createdAt D now

model DataQualityRun  # A41 ANA037
field checks J
field issueCount I 0
field runById S
field createdAt D now
model SelfHelpGuideProgress  # A41 WEL015 — which guide steps a learner has done
field studentId S
field guideId S
field stepNumber I
field doneAt D now
unique studentId, guideId, stepNumber
index studentId
