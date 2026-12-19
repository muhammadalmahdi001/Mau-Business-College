model A43LessonActivity  # A43 CNT054 — interactive diagram or learning activity (matching, ordering, hotspot, flow) inside a lesson
field lessonId S
field kind S
field title S
field spec J
field position I 0
field createdById S
field createdAt D now
index lessonId

model A43ActivityAttempt  # A43 CNT054 — a learner's attempt at an interactive activity
field activityId S
field userId S
field score I
field maxScore I
field response J
field createdAt D now
index activityId, userId
