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
