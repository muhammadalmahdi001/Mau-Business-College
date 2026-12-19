# Accessibility audit: what is done and what an outside audit must cover

## Done by program (batch L3)
`python3 tools/a11y/audit.py` runs axe-core (WCAG 2.0, 2.1 and 2.2 A and AA rules) on 62 screen views: learner and trainer, 1280 px light and 390 px dark. Result: **0 violations** after fixing: a microphone meter with no value, an invalid listbox on the search screen, a tab panel with no id, white-on-red chips at 3.9:1, muted text on the dark stage at 2.3:1.
Not covered by a program: screens that need a live class with many people, the administration screens (the demo seed has no administrator login), and anything an automatic rule cannot judge (reading order, meaningful labels, whether instructions make sense).

## What an outside audit must do (a program cannot)
Scope: WCAG 2.2 AA, all roles.
1. Screen readers on real devices: TalkBack with Chrome on Android; VoiceOver with Safari on iPhone; NVDA with Firefox or Chrome on Windows.
2. Keyboard only, on a desktop: sign in, join a class, chat, raise a hand, take a quiz, correct an attendance record, make captions.
3. Zoom to 200% and 400%, text-size "large", and Windows high-contrast mode.
4. Reduced motion, and a phone in landscape.
5. Captions: read a caption line made by the caption console on a real class; check timing and the replay track.
6. Kiswahili: the same journeys with the language set to Kiswahili, read by a Kiswahili-speaking screen-reader user.
7. Time-limited quizzes and the connection-lost flow for people who need more time.
Give the auditor: a demo server (`node tools/e2e/serve-l2-demo.mjs`), the logins in the sign-in screen's practice note, `/accessibility` (the statement), and this file. Ask for a list of failures against WCAG success criteria with the screen, steps and severity.
