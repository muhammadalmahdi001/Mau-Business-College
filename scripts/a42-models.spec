model A11yMediaAlternative  # A42 ACC008/009/010/022 — captions, transcripts, audio description and language alternatives attached to a lesson's media
field lessonId S
field kind S
field language S en
field body S?
field url S?
field mediaAssetId S?
field status S draft
field reviewedById S?
field createdById S
field createdAt D now
field updatedAt D now
unique lessonId, kind, language
index lessonId
index status

model A11yIssueReport  # A42 ACC019 — accessibility issue reported by a learner or staff member
field reporterId S
field courseId S?
field page S
field category S
field description S
field assistiveTech S?
field severity S medium
field status S open
field complianceItemId S?
field resolutionNote S?
field createdAt D now
field updatedAt D now
index status, severity
index reporterId

model A11yRemediationTask  # A42 ACC021 — fix tracked against a reported issue until verified
field issueId S
field action S
field ownerId S
field dueAt D?
field status S open
field doneAt D?
field verifiedById S?
field verifiedAt D?
field note S?
field createdById S
field createdAt D now
index issueId
index status, dueAt

model A11yConformanceRun  # A42 ACC026 — one WCAG conformance run: source checks plus recorded manual criteria
field standard S WCAG 2.1 AA
field results J
field passCount I 0
field failCount I 0
field manualCount I 0
field verdict S partial
field sourceAvailable B true
field runById S
field createdAt D now
index createdAt

model A11yAtTestResult  # A42 ACC025 — assistive-technology compatibility test log
field tool S
field toolVersion S?
field platform S
field page S
field task S
field outcome S
field notes S?
field testerId S
field testedAt D now
index tool, platform
index page

model A11yDocumentCheck  # A42 ACC011 — accessible-document checklist result for a lesson file or document
field title S
field lessonId S?
field mediaAssetId S?
field answers J
field score I 0
field issues J
field checkedById S
field createdAt D now
index lessonId

model A11yTextPresentation  # A42 ACC012 — per-user text spacing, width and font choices
field userId S
field letterSpacing F 0
field wordSpacing F 0
field paragraphSpacing F 1
field lineHeight F 1.5
field maxLineChars I 0
field fontFamily S default
field textAlign S start
field updatedAt D now
unique userId

model A11yExamArrangement  # A42 ACC015 — accessible examination arrangements beyond extra time
field assessmentId S
field studentUserId S
field restBreakMinutes I 0
field reader B false
field scribe B false
field separateRoom B false
field assistiveTech J
field paperFormat S standard
field status S requested
field decidedById S?
field decidedAt D?
field createdById S
field createdAt D now
unique assessmentId, studentUserId
index status

model A11yAssessmentAlternative  # A42 ACC017 — alternative assessment format request and decision
field assessmentId S
field studentUserId S
field format S
field barrier S
field reason S
field status S requested
field decidedById S?
field decisionNote S?
field decidedAt D?
field createdAt D now
index assessmentId
index studentUserId, status

model A11yAccommodationAccess  # A42 ACC030 — who looked at confidential accommodation data, and why
field viewerId S
field viewerRole S
field subjectUserId S
field purpose S
field allowed B true
field fields J
field at D now
index subjectUserId
index viewerId

model PathStepRule  # A42 PATH002-009 — unlock rules for one step of a learning path
field stepId S
field pathId S
field mode S free
field prerequisiteUnitIds J
field requirePreviousComplete B false
field minScore F?
field scoreUnitId S?
field releaseAt D?
field releaseAfterStepId S?
field releaseAfterDays I?
field minAttendancePct F?
field competencyIds J
field minCompetencyLevel S competent
field mandatory B true
field updatedById S
field updatedAt D now
unique stepId
index pathId

model PathMeta  # A42 PATH010/011/018/024 — path kind, remedial/enrichment trigger, revision counter and accessibility options
field pathId S
field kind S standard
field triggerUnitId S?
field belowPct F?
field atOrAbovePct F?
field version I 1
field accessOptions J
field certificateOnCompletion B false
field updatedById S
field updatedAt D now
unique pathId

model PathRevision  # A42 PATH018 — snapshot of a path before each change
field pathId S
field version I
field snapshot J
field reason S
field changedById S
field createdAt D now
unique pathId, version

model PathAssignment  # A42 PATH010/011/019 — a path given to a learner (trainer-assigned, remedial, enrichment, referral)
field pathId S
field studentId S
field assignedById S
field source S trainer
field reason S?
field dueAt D?
field status S active
field completedAt D?
field createdAt D now
unique pathId, studentId
index studentId, status

model PathGoal  # A42 PATH015 — learner-selected goal on a path
field studentId S
field pathId S?
field title S
field targetDate D?
field targetUnitIds J
field status S active
field createdAt D now
index studentId, status

model PathDiagnostic  # A42 PATH021 — prior-knowledge diagnostic result and placement
field studentId S
field pathId S
field answers J
field scorePct F
field placement S
field skippedUnitIds J
field takenAt D now
index studentId, pathId

model PathReferral  # A42 PATH023 — support referral triggered by path progress
field studentId S
field pathId S?
field trigger S
field supportKind S
field detail S
field status S open
field createdAt D now
field handledById S?
field handledAt D?
index studentId, status
index trigger, createdAt

model PathRecommendation  # A42 PATH012/013/014 — saved personalised recommendation with its reason
field studentId S
field kind S
field unitId S?
field outcome S?
field title S
field reason S
field resourceRef S?
field rank I 1
field status S open
field createdAt D now
index studentId, status

model PathCertificateIssue  # A42 PATH017 — certificate of path completion
field pathId S
field studentId S
field code S
field hash S
field issuedAt D now
field revokedAt D?
unique pathId, studentId
unique code

model PracticeActivity  # A42 SKL001-013 — one practice exercise: kind, instructions, config with answer key, max score
field kind S
field title S
field instructions S
field courseId S?
field unitId S?
field skill S general
field difficulty S medium
field config J
field maxScore F 10
field maxAttempts I 3
field timeLimitMins I?
field published B false
field createdById S
field createdAt D now
field updatedAt D now
index courseId, published
index skill, difficulty

model PracticeAttempt  # A42 SKL016/018 — learner attempt: answers, auto score, trainer override
field activityId S
field studentId S
field attemptNo I 1
field answers J
field autoScore F 0
field finalScore F 0
field maxScore F 0
field feedback J
field status S graded
field gradedBy S auto
field trainerFeedback S?
field gradedById S?
field startedAt D now
field submittedAt D now
field durationSec I 0
index activityId, studentId
index studentId, submittedAt

model SkillMastery  # A42 SKL017 — running mastery level per learner and skill
field studentId S
field skill S
field level F 0
field attempts I 0
field lastScorePct F 0
field status S novice
field updatedAt D now
unique studentId, skill

model SkillLessonProgress  # A42 SKL002/003/004 — progress through the digital-literacy, research and information-evaluation lessons
field studentId S
field lessonKey S
field status S started
field quizScorePct F?
field completedAt D?
field updatedAt D now
unique studentId, lessonKey

model PredictionModelRun  # A42 ANA012/039 — trained completion-prediction model with validation metrics and drift flag
field kind S completion
field version I
field weights J
field standardisation J
field metrics J
field sampleSize I 0
field trainSize I 0
field testSize I 0
field featureStats J
field driftScore F 0
field driftFlag B false
field status S active
field trainedById S
field trainedAt D now
index kind, trainedAt

model PredictionScore  # A42 ANA012 — stored prediction per learner for later validation against the real outcome
field runId S
field studentId S
field probability F
field band S
field factors J
field outcome S?
field scoredAt D now
index runId
index studentId

model FairnessReview  # A42 ANA040 — error-rate comparison across groups with limits stated
field runId S
field groupBy S
field minGroupSize I 10
field groups J
field flags J
field limits S
field reviewedById S
field decision S?
field decisionNote S?
field createdAt D now
index runId
