model A43LessonSetting  # A43 CNT008/023/025/037/038/039/042/043/044/057/058/059 — one row per lesson holding archive, prerequisite, time, release, visibility, expiry, ownership, licence, attribution, summary, further-reading and objective facts
field lessonId S
field archivedAt D?
field archivedById S?
field archiveReason S?
field prerequisiteLessonIds J
field estimatedMinutes I?
field releaseAt D?
field releaseAfterLessonId S?
field releaseAfterDays I?
field visibility S all
field visibleGroups J
field expiresAt D?
field expiryAction S hide
field ownerUserId S?
field ownerNote S?
field licence S?
field licenceUrl S?
field attributionText S?
field sourceUrl S?
field summary S?
field summaryAuto B false
field furtherReading J
field objectives J
field updatedById S?
field updatedAt D now
unique lessonId
index archivedAt
index expiresAt

model A43LessonAnnotation  # A43 CNT030 — trainer note pinned to a block of a lesson, visible to staff only or to learners
field lessonId S
field blockRef S?
field authorId S
field body S
field audience S staff
field resolved B false
field createdAt D now
index lessonId, audience

model A43LessonTranslation  # A43 CNT052/053 — translated or localised copy of a lesson per locale
field lessonId S
field locale S
field kind S translation
field title S
field body S
field status S draft
field translatedById S
field reviewedById S?
field sourceHash S
field createdAt D now
field updatedAt D now
unique lessonId, locale
index locale, status

model A43Citation  # A43 CNT045 — bibliographic reference attached to a lesson
field lessonId S
field citeKey S
field kind S book
field authors J
field title S
field year I?
field publisher S?
field url S?
field accessedAt D?
field createdById S
field createdAt D now
unique lessonId, citeKey

model A43GlossaryTerm  # A43 CNT056 — course glossary term
field courseId S
field term S
field definition S
field aliases J
field lessonIds J
field createdById S
field createdAt D now
unique courseId, term

model A43SelfCheck  # A43 CNT055 — embedded self-check question inside a lesson
field lessonId S
field blockRef S?
field kind S single
field prompt S
field options J
field answer J
field explanation S?
field hint S?
field position I 0
field createdById S
field createdAt D now
index lessonId

model A43SelfCheckAttempt  # A43 CNT055 — a learner's answer to a self-check
field checkId S
field userId S
field response J
field correct B
field createdAt D now
index checkId, userId

model A43ReviewChecklist  # A43 CNT048 — quality review of a lesson against a checklist
field lessonId S
field reviewerId S
field items J
field score F 0
field verdict S pending
field comment S?
field createdAt D now
index lessonId

model A43ContentEmbed  # A43 CNT015/016/018 — document, presentation or interactive embed on a lesson
field lessonId S
field kind S
field provider S
field url S
field embedUrl S
field title S
field width I?
field height I?
field sandbox S
field position I 0
field createdById S
field createdAt D now
index lessonId

model A43ContentReuse  # A43 CNT040 — a lesson reused in another course as a copy or a live link
field sourceLessonId S
field targetCourseId S
field targetLessonId S
field mode S copy
field sourceVersionHash S
field syncedAt D now
field createdById S
index sourceLessonId
index targetLessonId

model A43EditLock  # A43 CNT034 — collaborative editing lock with a heartbeat and the base text a session started from
field lessonId S
field userId S
field baseHash S
field baseBody S
field heartbeatAt D now
field startedAt D now
unique lessonId, userId
index lessonId, heartbeatAt

model A43ChangeSubscription  # A43 CNT060 — who gets told when a lesson changes
field lessonId S
field userId S
field channel S in_app
field lastNotifiedAt D?
field createdAt D now
unique lessonId, userId

model A43LiveRecurrence  # A43 LIVE028 — recurrence rule that generates the occurrences of a live class series
field templateSessionId S
field freq S weekly
field intervalN I 1
field byDay J
field untilAt D?
field countN I?
field exceptions J
field generatedUntil D?
field createdById S
field createdAt D now
unique templateSessionId

model A43LivePoll  # A43 LIVE014 — poll or live quiz inside a session
field sessionId S
field question S
field kind S poll
field options J
field correctIndex I?
field status S draft
field anonymous B false
field openedAt D?
field closedAt D?
field createdById S
field createdAt D now
index sessionId, status

model A43LivePollVote  # A43 LIVE014 — one vote per participant per poll
field pollId S
field userId S
field optionIndex I
field createdAt D now
unique pollId, userId

model A43LiveBreakout  # A43 LIVE013 — breakout room of a session
field sessionId S
field name S
field capacity I 8
field memberIds J
field status S open
field openedAt D?
field closedAt D?
field createdAt D now
index sessionId

model A43LiveFile  # A43 LIVE016 — file shared during a session
field sessionId S
field assetId S
field label S
field audience S all
field sizeBytes I
field mimeType S
field sharedById S
field createdAt D now
index sessionId

model A43LiveChat  # A43 LIVE010 — in-session chat message with moderation
field sessionId S
field userId S
field body S
field kind S message
field flagged B false
field hidden B false
field replyToId S?
field createdAt D now
index sessionId, createdAt

model A43LiveBoardOp  # A43 LIVE015 — whiteboard operation log
field sessionId S
field userId S
field seq I
field op S
field payload J
field createdAt D now
unique sessionId, seq

model A43LiveProvider  # A43 LIVE007/008/009 — conferencing provider settings per course or global
field courseId S?
field provider S jitsi
field baseUrl S
field features J
field secretRef S?
field audioOnlyFallback B true
field enabled B true
field updatedById S
field updatedAt D now
index courseId

model A43LiveEvent  # A43 LIVE022/023 — join, leave and provider events used for participation analytics and late-join tracking
field sessionId S
field userId S
field kind S
field at D now
field detail J
index sessionId, userId
index sessionId, kind

model A43LiveFeedback  # A43 LIVE034 — post-class feedback form
field sessionId S
field userId S
field ratings J
field comment S?
field createdAt D now
unique sessionId, userId

model A43LiveIncident  # A43 LIVE035 — incident reported during or after a session
field sessionId S
field reporterId S
field category S
field severity S medium
field detail S
field status S open
field resolutionNote S?
field resolvedById S?
field createdAt D now
index sessionId, status

model A43LiveCaption  # A43 LIVE031/032 — caption segment and transcript line
field sessionId S
field startMs I
field endMs I
field speakerId S?
field text S
field source S manual
field createdAt D now
index sessionId, startMs

model A43LiveAccessPref  # A43 LIVE030/033 — a participant's accessibility and low-bandwidth preferences
field userId S
field captions B true
field highContrast B false
field largeText B false
field reducedMotion B false
field audioOnly B false
field maxVideoKbps I 0
field slidesOnly B false
field updatedAt D now
unique userId

model A43LiveSecurity  # A43 LIVE020/037/038 — meeting access rules, recording expiry and download restrictions per session
field sessionId S
field passcodeHash S?
field waitingRoom B false
field enrolledOnly B true
field allowedEmailDomains J
field maxParticipants I 70
field lockedAt D?
field recordingExpiryDays I?
field recordingDownload S staff
field watermark B true
field updatedById S
field updatedAt D now
unique sessionId

model A43LiveCancelNotice  # A43 LIVE024 — cancellation notice sent for a session
field sessionId S
field reason S
field notified I 0
field sentById S
field sentAt D now
index sessionId

model A43CalendarFeed  # A43 LIVE029/MOB009 — private calendar feed token per user
field userId S
field tokenHash S
field createdAt D now
field rotatedAt D?
unique userId
index tokenHash

model A43MobileUpload  # A43 MOB011/018 — chunked upload that can be resumed
field userId S
field fileName S
field mimeType S
field totalBytes I
field chunkSize I
field receivedChunks J
field sha256 S?
field purpose S assignment
field status S open
field assetId S?
field expiresAt D
field createdAt D now
index userId, status

model A43EvidenceCapture  # A43 MOB012 — camera evidence with capture metadata
field userId S
field uploadId S
field assignmentId S?
field capturedAt D
field latitude F?
field longitude F?
field deviceNote S?
field sha256 S
field createdAt D now
index userId
index assignmentId

model A43OfflinePack  # A43 MOB014 — what a learner downloaded for offline use
field userId S
field deviceId S
field courseId S
field manifest J
field bytes I
field etag S
field createdAt D now
unique userId, deviceId, courseId

model A43SyncOp  # A43 MOB015/016/017 — client operation applied on sync, with its conflict outcome
field userId S
field deviceId S
field opId S
field kind S
field entityId S
field payload J
field clientAt D
field status S applied
field conflict J?
field createdAt D now
unique userId, opId
index userId, status

model A43PushSubscription  # A43 MOB008 — web push endpoint
field userId S
field endpoint S
field p256dh S
field auth S
field createdAt D now
unique userId, endpoint

model A43AssessmentSnapshot  # A43 MOB019 — autosaved state of an interrupted assessment
field userId S
field assessmentId S
field answers J
field currentIndex I 0
field remainingSeconds I?
field deviceId S
field savedAt D now
unique userId, assessmentId

model A43AppRelease  # A43 MOB024 — published app version and whether it must be installed
field version S
field minSupported S
field notes S
field forced B false
field publishedById S
field publishedAt D now
unique version
