model A45TstRun  # A45 TST007-TST040 — a recorded run of one test pack (CI, manual or self-check) with counts and failures
field packCode S
field source S manual
field tests I 0
field passed I 0
field failed I 0
field skipped I 0
field durationMs I 0
field failures J
field recordedById S
field createdAt D now
index packCode,createdAt
model A45TstFinding  # A45 TST007/016/021/033-035 — a problem a pack's checks found at request time, kept until someone resolves it
field packCode S
field rule S
field subject S
field detail S
field status S open
field resolvedById S?
field resolvedAt D?
field createdAt D now
index packCode,status
