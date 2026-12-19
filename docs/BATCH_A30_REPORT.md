# Batch A30 report
Marked blue: 16 (CMP032 SUP022 SUP001 LIVE036 INTG020 INTG013 TST002 TST003 TST030 MOB013 MOB020 ACC023 UX003 UX004 APL014 COL024). Blue total 824 of 829.
Left: CBA005 FDB020 SRCH023 EXTN016 EXTN018 (see NEXT_BATCH.md).
New migrations: 20261027090000_a30_rpl_evidence, 20261027091000_a30_support_article, 20261027092000_a30_ticket_external_ref, 20261027093000_a30_peer_review_moderation.
Tests: 12 new lms-a30-* files, 42 tests, all passing (pure rules, openapi/schema/static checks). NOT run: tsc, full npm test, any database test, any browser.
Bugs fixed: service worker cached signed-in API data for the next user on the device; offline lessons survived sign-out; LessonView loaded heavy media in low-bandwidth mode because its flag froze at first render; generic appeals route had no self-decision check; peer reviews the author could not individually report; stale openapi.json.
Flagged, not fixed: unsigned M-Pesa callback; UX004 applied to 3 forms only.
