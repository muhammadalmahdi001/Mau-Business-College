# Batch L3 — result

Closes the "not built" list of `NEXT_BATCH.md` (L2) except the things that need people, devices or another machine.
Tests: 292 pass (`node --test tools/unit/*.test.js tools/dom/*.test.js`; the DOM tests need `npm install` for jsdom, and skip without it).
Browser: `tools/e2e/sweep_sw.py` (every older screen, three roles, English and Kiswahili: no page errors or 5xx), `tools/a11y/audit.py` (axe-core, 62 screen views: 0 problems), `tools/e2e/responsive_l2.py` (27 screens at 390 px: no sideways scroll, no small tap targets).

| Code | What | Status |
|---|---|---|
| L3-001 | Caption console: captioner seat, typed or browser-recognised lines, corrections, phrase bank | Built; speech recogniser is black box |
| L3-002 | Large classes (up to 70) by media server or YouTube stream; seat ceiling by tier | Built; media server and YouTube are black box |
| L3-003 | Trainer class-level quiz review | Built and tested |
| L3-004 | Learners opt in to share connection tests with class staff (off by default) | Built and tested |
| L3-005 | Push choices, remove device, server-sent class reminders (quiet hours respected) | Built; real push delivery is black box |
| L3-006 | Weekly review e-mail (opt-in, Sunday evening Nairobi, English or Kiswahili) and "review ready" push | Built; real mail delivery is black box |

Also in this batch
- Kiswahili for the staff, administration and older learner screens (about 1,200 new sentences; `tools/wrap-lt.mjs` did the wrapping, `tools/add-sw.py` merges translations, `tools/unit/l3-i18n-older-screens.test.js` keeps them complete).
- Phone pass for schedule, results, attendance, class summary, feedback (tap targets, wrapping tabs).
- DOM component test layer: `tools/dom/` (harness with jsdom and a fake fetch).
- Automated accessibility audit and the brief for an outside audit: `docs/ACCESSIBILITY_AUDIT_L3.md`.
- Fixes found on the way: the page security policy blocked the media-server connection (now follows the media settings); the room tab panel had no id; the search results used an invalid listbox; the microphone meter had no value; two colour contrasts.

## How large classes work (L3-002)
- `interactive` (default): at most 21, mesh or media server, everyone can use a camera.
- `large`: up to `LC_LARGE_MAX` (default 70, never above 200). Needs the media server (`mode: sfu` plus `LC_SFU_URL/KEY/SECRET`). Learners get microphone grants only (no camera), staff keep theirs. If the media server is lost the class does **not** fall back to the mesh; staff get an alert.
- `broadcast`: needs `LC_YOUTUBE_MODE=1` and a YouTube live link. The room embeds the privacy-enhanced player; learners take part by chat, questions and polls; the trainer sees how many are watching.
- The institution-wide seat setting stays at 21 or less; only a class's own tier raises it.

## Black boxes (written, not run against the real thing)
1. Chrome/Edge speech recogniser listening to a trainer, in English and Kiswahili (L3-001).
2. A media server carrying 60+ phones; the stage changes in `room/stage.js` for large and streamed classes; a real YouTube live in the embed (L3-002).
3. A real push service delivering a reminder to a closed browser; iPhone needs the Home Screen app (L3-005).
4. A real mail server delivering the weekly review (L3-006).
5. Every Kiswahili sentence was written by Claude. **A Kiswahili speaker must read them** before learners see them (`frontend/js/locales/learn-sw.js`).
6. The outside accessibility audit with real assistive technology.

## Still English in Kiswahili mode
- Text the server writes into notifications and alerts (for example "Only 2 of 25 students are in…", disk and ledger alerts).
- The sentence in `learn/lib/eligibility.js` ("You would need N of the M classes left…").
- Names of codes, roles and statuses shown as data.
