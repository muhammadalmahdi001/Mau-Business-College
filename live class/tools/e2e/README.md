# Browser checks used in batch L1

These are the scripts that were run against the live server with headless Chromium (Playwright for Python, fake camera and microphone).
They are checks, not a finished test suite; the automated suite is planned for the next batch.

1. Start the server: `LC_DATA_DIR=/tmp/lcdata PORT=4300 node server.js`
2. Make a fresh live class and write its id to `/tmp/sid` (an instant class from `POST /api/v1/classes/instant`).
3. Run any script with `python3 tools/e2e/<name>.py`. `room_actions.py` takes two real users through chat, hands, a poll, a quiz, the whiteboard, an upload and a recording.

Logins are rate limited, so run the scripts one at a time. Disk-space guard: if the host is nearly full, recording start returns `disk_space_critical`.


## Batch L2

Start the seeded demo server, then run the three scripts (each exits non-zero on any failure):

    npm run e2e:l2:demo        # leave running; writes /tmp/l2info.json
    npm run e2e:l2             # learner_l2.py, offline_l2.py, responsive_l2.py

Logins are rate limited: run one script at a time (the npm script does).
