# Batch 3 notes

**Result:** 114 new dedicated services (cumulative 393: Batch 1 159, Batch 2 120, Batch 3 114). Register after Batch 3: BUILT 418, PARTIAL 181, UNBUILT 160 of 759. Tests: 401/401 passing, 0 failing, 0 skipped. Five more TSX components (learner dashboard, assessor queue, notification preferences, upload plan, RPL declaration).

## Behaviour changes to earlier work
- POE-NOT-003 (written in this batch) was corrected during testing: deadline reminders now fire only for the *current* reminder band and are not back-filled when an earlier band was missed.
- No Batch 1/2 service logic was changed.

## Honest notes on tests
Four tests initially failed because my expectations were wrong (RPL-001 log length, RPL-004 merged months, NOT-003 band logic - a real design fix, ADM-010 problem count); five more because of miscounted problem lists in new tests (ACC-008, WORK-014, VBL-010, ASMT-029, EVID-006). Services were verified by hand against the intended rules before the tests were corrected.

## Added by namespace
- ACC: 4
- ADM: 9
- ASMT: 5
- AUD: 6
- CDACC: 13
- EVID: 6
- MAP: 4
- NITA: 15
- NOT: 11
- OPS: 3
- REP: 9
- RPL: 8
- STO: 5
- SUB: 4
- VBL: 4
- VER: 4
- WORK: 4

## New codes
- POE-MAP-004 Maintain learning outcomes
- POE-MAP-006 Maintain elements of competency where applicable
- POE-MAP-010 Maintain critical aspects of competence
- POE-MAP-011 Maintain required assessment conditions
- POE-EVID-002 Upload photographs and image sequences
- POE-EVID-003 Upload video evidence
- POE-EVID-004 Upload audio evidence
- POE-EVID-005 Upload spreadsheets and structured data
- POE-EVID-006 Upload source files and digital work products
- POE-EVID-022 Capture workplace logs and activity records
- POE-ASMT-003 Record assessment context
- POE-ASMT-004 Record assessment instructions for learners
- POE-ASMT-005 Record assessor instructions
- POE-ASMT-015 Support third-party reports where appropriate
- POE-ASMT-029 Support oral-question records
- POE-VER-008 Record verification criteria
- POE-VER-011 Record verifier findings
- POE-VER-019 Escalate unresolved assessment disputes
- POE-VER-023 Support external verifier access under controlled permissions
- POE-CDACC-001 Configure a TVET CDACC assessment-body profile
- POE-CDACC-002 Map portfolios to applicable CDACC qualification records
- POE-CDACC-004 Import approved curriculum and unit metadata
- POE-CDACC-005 Track the source and version of imported standards
- POE-CDACC-006 Support continuous PoE compilation during training
- POE-CDACC-008 Support evidence compilation before summative assessment
- POE-CDACC-009 Support the applicable practical assessment evidence workflow
- POE-CDACC-013 Support applicable internal assessor reports
- POE-CDACC-015 Support applicable external assessment preparation
- POE-CDACC-018 Generate configurable assessment summary reports
- POE-CDACC-019 Record the assessment series and candidate reference where applicable
- POE-CDACC-023 Record corrective action following an evidence-gap review
- POE-CDACC-028 Support a documented manual submission process if no approved API is available
- POE-NITA-001 Configure a separate NITA assessment-body profile
- POE-NITA-003 Support qualification-pack imports from validated official sources
- POE-NITA-008 Support candidate trade and grade references where applicable
- POE-NITA-011 Support applicable trade-testing booking references
- POE-NITA-012 Support testing-series and scheduled-test references
- POE-NITA-013 Support applicable examiner assignments
- POE-NITA-016 Support practical task instructions
- POE-NITA-018 Support technical drawings and specifications where applicable
- POE-NITA-020 Support task completion checklists
- POE-NITA-021 Support materials and equipment records where relevant
- POE-NITA-025 Support applicable oral and theoretical assessment records
- POE-NITA-027 Support examiner submission of assessment results for authorised review
- POE-NITA-028 Support result verification workflow
- POE-NITA-038 Support NITA-specific evidence export templates
- POE-NITA-039 Support manual workflows when direct integration is unavailable
- POE-WORK-004 Record workplace supervisor details
- POE-WORK-005 Record workplace supervisor authorisation
- POE-WORK-014 Support workplace assessment visits
- POE-WORK-016 Support workplace evidence linked to criteria
- POE-VBL-002 Link VBL practical activities to competency criteria
- POE-VBL-010 Link inventory and purchasing exercises to relevant competencies
- POE-VBL-013 Record the source activity and its unique identifier
- POE-VBL-018 Support approved evidence exports from the VBL
- POE-RPL-001 Support a configurable RPL portfolio workflow
- POE-RPL-003 Capture the candidate's declaration of prior learning
- POE-RPL-004 Capture workplace experience references
- POE-RPL-005 Capture prior training and qualification evidence
- POE-RPL-010 Support practical challenge assessments
- POE-RPL-011 Support evidence verification and authenticity checks
- POE-RPL-013 Record authorised RPL decisions
- POE-RPL-015 Preserve the RPL decision trail
- POE-SUB-011 Assign submissions to authorised reviewers
- POE-SUB-012 Support review queues and workload allocation
- POE-SUB-019 Support documented submission exceptions
- POE-SUB-022 Track unresolved remediation actions
- POE-AUD-006 Record changes to evidence metadata
- POE-AUD-007 Record mappings added or removed
- POE-AUD-009 Record verification and moderation decisions
- POE-AUD-010 Record portfolio submissions and exports
- POE-AUD-014 Maintain traceable references between evidence and decisions
- POE-AUD-016 Support evidence-retention and disposal audit trails
- POE-ACC-008 Support low-bandwidth workflows
- POE-ACC-010 Support configurable evidence-submission accommodations
- POE-ACC-012 Support alternative evidence formats where authorised
- POE-ACC-013 Preserve equivalent assessment requirements when adjustments are made
- POE-REP-001 Provide learner portfolio dashboards
- POE-REP-003 Provide assessor review dashboards
- POE-REP-004 Provide internal verifier dashboards
- POE-REP-005 Provide authorised institutional oversight dashboards
- POE-REP-012 Report remediation tasks
- POE-REP-013 Report verification sampling results
- POE-REP-020 Report retention and archival actions
- POE-REP-026 Support configurable date ranges
- POE-REP-028 Support report generation audit records
- POE-NOT-001 Notify learners when a portfolio is created
- POE-NOT-002 Notify learners of missing required evidence
- POE-NOT-003 Notify learners of upcoming deadlines
- POE-NOT-004 Notify learners when evidence is returned
- POE-NOT-005 Notify learners of review decisions
- POE-NOT-006 Notify assessors of assigned portfolios
- POE-NOT-007 Notify assessors of new submissions
- POE-NOT-008 Notify verifiers of assigned sampling tasks
- POE-NOT-010 Notify authorised users of integration failures
- POE-NOT-015 Support notification preferences where permitted
- POE-NOT-016 Record notification delivery status where available
- POE-STO-007 Support approved evidence compression without modifying originals
- POE-STO-008 Generate downloadable portfolio packages
- POE-STO-014 Support long-term archival formats where feasible
- POE-STO-022 Record archive and restore operations
- POE-STO-024 Ensure backups and exports preserve access restrictions
- POE-ADM-004 Configure evidence types
- POE-ADM-005 Configure evidence-size and file-type policies
- POE-ADM-006 Configure assessment outcome vocabularies
- POE-ADM-007 Configure approval workflows
- POE-ADM-008 Configure review and remediation deadlines
- POE-ADM-009 Configure sampling rules
- POE-ADM-010 Configure retention policies
- POE-ADM-016 Configure evidence-quality checklists
- POE-ADM-023 Support data-quality diagnostics
- POE-OPS-009 Monitor upload failures
- POE-OPS-023 Document capacity assumptions and measured performance
- POE-OPS-024 Avoid claiming a concurrency limit has been validated without load-test results

## What remains (UNBUILT by namespace)
- TST: 16
- NITA: 13
- ASMT: 12
- INT: 12
- SEC: 11
- OPS: 11
- EVID: 10
- ADM: 9
- VBL: 7
- STO: 7
- CDACC: 6
- WORK: 6
- ASSR: 5
- ID: 4
- REP: 4
- QUAL: 3
- APPEAL: 3
- NOT: 3
- DOC: 3
- CORE: 2
- MAP: 2
- FOL: 2
- AUD: 2
- ACC: 2
- CONT: 1
- VER: 1
- RPL: 1
- SUB: 1
- DEC: 1

## Still requires the LMS
Persistence/CRUD for registries, portfolios and evidence; upload transport and storage; identity/role mapping; gradebook, VBL, notification and file-store adapters; the real gap matrix; UI integration and styling; regression tests against existing LMS behaviour. Nothing in Batches 1-3 has been verified against the LMS.

## Ideas for Batch 4 that need no LMS
Remaining ASSR/VER/QUAL/CONT logic (review checklists, return-for-correction records, revalidation scheduling, provenance chains), remaining EVID kind-specific records (written scripts, marked scripts, simulation outputs), NITA records still unbuilt (examiner reports, certificate-verification and replacement requests), more report generators, and learner/assessor/verifier view-model services.
