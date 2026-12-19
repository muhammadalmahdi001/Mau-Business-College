model PathDiagnosticSet  # A42 PATH021 — prior-knowledge diagnostic questions for a path
field pathId S
field questions J
field skipAtPct F 80
field fastTrackAtPct F 50
field updatedById S
field updatedAt D now
unique pathId

model PracticeRunnerProvider  # A42 SKL013 — configured external code-runner (sandbox) endpoint
field name S
field endpoint S
field languages J
field secretRef S?
field enabled B true
field createdById S
field createdAt D now
field lastCheckedAt D?
field lastStatus S?
unique name
