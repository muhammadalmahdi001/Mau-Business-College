# Live class fixes (this batch)

1. Screen share not visible to others: the screen is now sent as its own video track (the camera keeps running) and shown in its own large tile. Connections use "perfect negotiation", so adding or removing a share never collides with other changes.
2. Cameras not visible: tiles no longer use absolute layout; listen-only people still receive video; sound/video start is recovered after browser autoplay blocks ("Tap to start" button).
3. Development codes and the Feature register are gone from the frontend (route, menu, view, generated cards). "Smart tools" is now "Insights and reports" (Attendance, Reports, Timetable, Quizzes) and the in-class tab is "Teaching tools" (Pick a student, Groups, Class pulse, Questions, Summary).
5. Echo: your own tile was never muted (the muted attribute was set after the element existed). It is now muted as a property. Noise cancellation: browser echo/noise/gain plus a filter chain and adaptive noise gate, with an Off / Light / On / Strong choice in the Quality menu.
6. Bandwidth: see frontend/js/shared/video-quality.js. One upload per person on the media server (simulcast), each viewer picks Auto or 144p-2160p; direct mode splits a small upload budget and sends audio only to the rest. Server change: signal kinds "qos" and "meta" allowed.

Tests: tools/unit/video-quality.test.js (planner + noise gate). All 318+ unit tests pass.

7. Student screen share: the role table refused students ("share.screen") before the trainer's per-student switch was even checked, so a student could never share. Students are now allowed by role; the trainer's per-student Screen switch (or a preset that enables it) still decides who may share. Tested: trainer grants, student shares, trainer and another student see the screen.
