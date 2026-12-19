# A59 — hand-built LMS screens (frontend only)

New screens (all call real routes; no generated forms; each lists its routes in the file header):
- /trainer/grading-desk — bulk grade with preview, grade-change requests, marking-guide templates
- /trainer/course-care — team board, handover, evaluation reply, outcome coverage, flagged posts, backups
- /trainer/practice-desk — reflections, resource shelf, workload + calendar, referrals, permissions
- /trainer/help-centre, /admin/help-centre — shared HelpHub (onboarding, guides, FAQ, fixes, videos, tickets)
- /admin/training-office — grade-change decisions, exam permissions, sensitive records, flagged evaluations, workload, referrals
- /admin/help-office — author/publish, versions, review schedule, videos/downloads, onboarding progress, search gaps
- /admin/wellbeing-desk — difficulty/barrier queues, private messages, confidentiality, outcomes, escalation, reminders
- /admin/examiner-desk (examiner) and /admin/examiner-office (office) — registry-ext
- /admin/regulatory-register, /admin/compliance-evidence — registry-reg37
- /admin/feedback-office — moderation, flags, lesson/course reviews, audit trail
Shared kit: components/portal/ui59.tsx, components/portal/HelpHub.tsx. Wired in App.tsx, trainerLinks, adminLinks, role-access.

Known limits: `tsc -b` and `vite build` pass; screens were NOT run against a live backend. Many response shapes are read defensively (field names guessed from services), so check each screen once against real data.
Not done: course-review checklist submit, survey picker for findings→actions, programme evidence review (examiner), registry-extn44/platform screens.
