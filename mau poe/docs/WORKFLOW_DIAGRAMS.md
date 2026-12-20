# Workflow diagrams (Mermaid)

## Portfolio lifecycle (POE-CORE-011/012, table in `core/lifecycle.ts`)
```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> active: student/trainer/coordinator
  active --> submitted: student (owner only)
  submitted --> under_review: assessor/coordinator
  under_review --> returned: assessor (reason required)
  under_review --> verified: internal verifier (must differ from assessor)
  returned --> active: student
  verified --> archived: registrar/admin
  draft --> withdrawn: reason required
  active --> withdrawn: registrar/coordinator, reason required
  archived --> active: controlled reopen (POE-CORE-018, limited)
```
## Evidence submission (POE-EVID-037/SEC-014/EVID-038/040/041/042)
```mermaid
flowchart LR
  A[Select file] --> B[Type/size EVID-037] --> C[Content sniff SEC-014] --> D[Alt text EVID-036] --> E[Chunk upload EVID-038 resumable]
  E --> F[draft] --> G[staged EVID-040] --> H{checks pass?}
  H -- yes --> I[submitted] --> J[review]
  H -- no --> G
  I --> K[withdraw EVID-042] --> G
  J --> L[new version EVID-041, never overwritten]
```
## Decision path (POE-ASSR-030, QUAL-030, DEC-016/017/020)
```mermaid
flowchart LR
  Ev[Evidence + flags] --> As[Assessor (human)] --> R[recommended] --> V[independent final authorisation] --> F[final]
  F --> GB[pending to gradebook DEC-014] --> Rec[reconcile DEC-017]
  F -. never automatic .-> Cert[Award/certificate]:::no
  classDef no stroke-dasharray: 4
```
