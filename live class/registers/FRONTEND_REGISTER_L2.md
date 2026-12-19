# Frontend register, batch L2

Status key: **built** = written, unit-tested and exercised in a real browser. **partial** = works, with a stated limit.

| Code | Feature | Status | Where |
|---|---|---|---|
| FE-145 | Learner hub: next class, to-do, standing, key dates, tools | built | views/learn/hub.js, L2-002 |
| FE-146 | Planner: week/month/agenda, clashes, calendar file, reminders | built | views/learn/planner.js, learn/reminder-runtime.js |
| FE-147 | Personal notes: library, editor, autosave, offline, conflicts, marks | built | notes.js, note-editor.js, L2-004 |
| FE-148 | In-class "My notes" tab | built | room/learner-notes.js |
| FE-149 | Quiz centre, attempt (offline-safe, server clock), review | built | quiz-*.js, L2-006 |
| FE-150 | Study sheet, glossary, flashcards (Leitner) | built | study.js, glossary.js, flashcards.js, L2-005 |
| FE-151 | Replay library and study player (transcript, marks, resume) | built | replay-library.js, watch.js, L2-009 |
| FE-152 | My progress: calendar, "what if", certificate | built | progress.js, L2-007 |
| FE-153 | My week, goals, study timer | built | week.js, study-timer.js, L2-011 |
| FE-154 | Key dates and revision planner | built | key-dates.js, revision.js, L2-012 |
| FE-155 | Achievements and leaderboard choice | built | achievements.js, L2-008 |
| FE-156 | Preferences synced to the account | built | preferences.js, learn/prefs-sync.js, L2-003 |
| FE-157 | Connection test | built | connection.js, L2-010 |
| FE-158 | Offline centre; persisted write queue (FE-037) | built | offline-centre.js, learn/lib/outbox.js |
| FE-159 | Fix a problem troubleshooter | built | fix-problem.js, learn/lib/troubleshoot.js |
| FE-160 | Getting started checklist | built | start.js, learn/onboarding-card.js |
| FE-161 | Find anything | built | find.js |
| FE-162 | My data: backup, restore, delete notes | built | my-data.js |
| FE-163 | Accessibility statement, "?" shortcuts | built | accessibility.js, shortcuts-runtime.js |
| FE-140 | Live captions overlay for learners | partial | room/captions.js. Receives captions; does not create them (see NEXT_BATCH.md) |
| FE-141 | Phone dock, sheet, focus mode | built | room/mobile-dock.js |
| FE-023 | High contrast, reduced motion, forced colours | built | css/contrast.css |
| FE-022 | Print styles | built | css/print.css |
| FE-039 | Kiswahili | partial | every L2 sentence; older L1 screens still English |
| FE-144 | Automated tests | partial | 241 unit tests and 3 browser scripts; see NEXT_BATCH.md |
| L2-001..012 | Backend services | built | src/services/l2/ |
