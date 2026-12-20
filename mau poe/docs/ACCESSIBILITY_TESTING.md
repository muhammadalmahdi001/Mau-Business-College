# Accessibility testing (POE-TST-021, POE-ACC-001 to 015)

## What is tested automatically

`POE-TST-021` opens the real console in Chromium on a throw-away instance and checks, by keyboard and by reading the page:

| Check | How |
|---|---|
| Sign-in form | Every field has a label, one `h1`, a `main` landmark, a wrong password is announced as an alert |
| Skip link | First stop in the tab order, and it moves focus to the main content |
| Landmarks | Present and labelled; current feature marked; live region exists |
| Feature list | Filter, arrow to a result, open with Enter; focus indicator visible |
| Contrast | 4.5:1 for body, muted text, links and buttons, in light and dark schemes |
| Small screens | No horizontal scrolling at 320 px wide |
| Controls | Every control in the feature panels has an accessible name; every image has alt text |

`POE-TST-022` repeats the evidence submission on a phone-sized screen with touch. `POE-TST-023` does it on a throttled connection and recovers from a dropped upload.

Profiles: `smoke` (a sample of panels, about a minute), `standard`, `heavy` (every panel). The panel in the console runs `smoke`. The CI workflow runs the tests in `tests/b6/probes.test.ts`.

## What it cannot tell you

An automatic check finds missing names, bad order and low contrast. It cannot tell whether the page *makes sense* when read aloud. Before a release that changes screens, a person should also:

1. Go through sign-in, opening a portfolio, uploading evidence and viewing a decision with a screen reader (NVDA with Firefox or Chrome on Windows; VoiceOver with Safari on iPhone), with the screen turned off.
2. Use the whole console with the keyboard only, without a mouse.
3. Zoom to 200% and 400% and check nothing is cut off.
4. Try it with a phone in the narrowest browser width and large text turned on.
5. Record the result as an acceptance sign-off with `POE-TST-030` (`signoff`), naming the tool and version used.

Until those steps are recorded, the accessibility features are *tested by machine* and not *accepted by a person*; the register says which.
