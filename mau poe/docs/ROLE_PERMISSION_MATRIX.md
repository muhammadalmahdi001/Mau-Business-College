# Role-permission matrix (generated from service metadata - do not edit)

Source of truth: `meta.roles` in each service. Enforced server-side by `defineService`. "any" services still apply their own ownership/independence rules.

## Services callable per role
| Role | Services |
|---|---|
| student | 212 |
| trainer | 250 |
| internal_assessor | 314 |
| internal_verifier | 244 |
| external_assessor | 164 |
| external_verifier | 151 |
| centre_manager | 179 |
| programme_coordinator | 314 |
| attachment_supervisor | 167 |
| employer_rep | 143 |
| rpl_assessor | 217 |
| qa_officer | 326 |
| registrar | 218 |
| institution_admin | 226 |
| system_admin | 190 |
| auditor | 169 |

## Per service
| Code | Name | Roles |
|---|---|---|
| POE-ACC-005 | Support captions and transcripts for media | trainer, internal_assessor, student, system_admin |
| POE-ACC-006 | Support accessible document previews where feasible | system_admin, qa_officer, trainer, internal_assessor, student |
| POE-ACC-008 | Support low-bandwidth workflows | any authenticated actor (object-level checks inside) |
| POE-ACC-010 | Configure evidence-submission accommodations | institution_admin, qa_officer, programme_coordinator |
| POE-ACC-012 | Support alternative evidence formats where authorised | internal_assessor, programme_coordinator, student |
| POE-ACC-013 | Preserve equivalent assessment requirements when adjustments are made | internal_assessor, internal_verifier, qa_officer |
| POE-ADM-002 | Configure assessment-body profiles | institution_admin, system_admin, qa_officer |
| POE-ADM-004 | Configure evidence types | institution_admin, qa_officer |
| POE-ADM-005 | Configure evidence-size and file-type policies | institution_admin, qa_officer, system_admin |
| POE-ADM-006 | Configure assessment outcome vocabularies | qa_officer, institution_admin |
| POE-ADM-007 | Configure approval workflows | institution_admin, qa_officer |
| POE-ADM-008 | Configure review and remediation deadlines | institution_admin, qa_officer |
| POE-ADM-009 | Configure sampling rules | qa_officer, institution_admin, internal_verifier |
| POE-ADM-010 | Configure retention policies | institution_admin, qa_officer, registrar |
| POE-ADM-015 | Configure standards versions | qa_officer, programme_coordinator, institution_admin |
| POE-ADM-016 | Configure evidence-quality checklists | qa_officer, institution_admin, internal_verifier |
| POE-ADM-018 | Configure integration settings without exposing secrets | institution_admin, system_admin, auditor, qa_officer |
| POE-ADM-019 | Maintain configuration-change history | institution_admin, system_admin, qa_officer |
| POE-ADM-021 | Support controlled feature flags | any authenticated actor (object-level checks inside) |
| POE-ADM-023 | Support data-quality diagnostics | system_admin, qa_officer, institution_admin |
| POE-APPEAL-001 | Allow learners to initiate an authorised assessment appeal | student |
| POE-APPEAL-002 | Capture appeal grounds | student |
| POE-APPEAL-003 | Capture supporting documentation | student, programme_coordinator, qa_officer |
| POE-APPEAL-004 | Enforce configured appeal deadlines | any authenticated actor (object-level checks inside) |
| POE-APPEAL-005 | Record appeal acknowledgements | programme_coordinator, qa_officer, registrar, system_admin |
| POE-APPEAL-006 | Assign appeals to authorised independent reviewers | programme_coordinator, qa_officer, institution_admin |
| POE-APPEAL-007 | Prevent conflicted reviewers from deciding an appeal | qa_officer, programme_coordinator, institution_admin |
| POE-APPEAL-008 | Record investigation findings | qa_officer, programme_coordinator, internal_verifier, external_verifier |
| POE-APPEAL-009 | Record the authorised appeal outcome | qa_officer, programme_coordinator, institution_admin |
| POE-APPEAL-010 | Support reassessment recommendations | qa_officer, programme_coordinator, internal_verifier |
| POE-APPEAL-011 | Notify the learner of the outcome | programme_coordinator, qa_officer, registrar, system_admin |
| POE-APPEAL-012 | Preserve the original decision and all appeal records | qa_officer, auditor, registrar, programme_coordinator |
| POE-APPEAL-013 | Support escalation under applicable policy | qa_officer, programme_coordinator, institution_admin, student |
| POE-APPEAL-015 | Generate appeal audit reports | qa_officer, auditor, institution_admin |
| POE-ASMT-001 | Create assessment plans for applicable units | trainer, internal_assessor, programme_coordinator, qa_officer |
| POE-ASMT-002 | Associate assessment plans with curriculum versions | trainer, internal_assessor, programme_coordinator, qa_officer |
| POE-ASMT-003 | Record assessment context | trainer, internal_assessor, rpl_assessor |
| POE-ASMT-004 | Record assessment instructions for learners | trainer, internal_assessor, qa_officer |
| POE-ASMT-005 | Record assessor instructions | trainer, internal_assessor, qa_officer, internal_verifier |
| POE-ASMT-006 | Record assessment conditions and resources | internal_assessor, trainer, programme_coordinator, centre_manager |
| POE-ASMT-009 | Support observation-based assessment | internal_assessor, rpl_assessor, external_assessor, trainer |
| POE-ASMT-010 | Support questioning and oral assessment | internal_assessor, rpl_assessor, external_assessor |
| POE-ASMT-011 | Support written knowledge assessment | trainer, internal_assessor, rpl_assessor |
| POE-ASMT-012 | Support practical demonstrations | internal_assessor, rpl_assessor, external_assessor |
| POE-ASMT-013 | Support projects and structured activities | trainer, internal_assessor, student, programme_coordinator |
| POE-ASMT-014 | Support review of products and work outputs | internal_assessor, external_assessor, rpl_assessor, trainer |
| POE-ASMT-015 | Support third-party reports where appropriate | internal_assessor, rpl_assessor, trainer |
| POE-ASMT-016 | Support portfolios as an assessment method | internal_assessor, rpl_assessor, internal_verifier, programme_coordinator |
| POE-ASMT-017 | Support workplace assessment | internal_assessor, programme_coordinator, trainer, attachment_supervisor |
| POE-ASMT-018 | Support simulation-based assessment where permitted | internal_assessor, programme_coordinator, internal_verifier, qa_officer |
| POE-ASMT-019 | Support assessment tool versioning | trainer, internal_assessor, qa_officer, programme_coordinator |
| POE-ASMT-020 | Support assessment tool approval workflows | internal_verifier, qa_officer, programme_coordinator, internal_assessor |
| POE-ASMT-021 | Support tool validation records | internal_verifier, qa_officer |
| POE-ASMT-022 | Support pilot-test records where applicable | internal_verifier, qa_officer, trainer |
| POE-ASMT-023 | Support assessment evidence matrices | trainer, internal_assessor, qa_officer, internal_verifier |
| POE-ASMT-025 | Support performance-criteria weighting where specified | internal_assessor, qa_officer, programme_coordinator |
| POE-ASMT-026 | Support assessor checklists | trainer, internal_assessor, qa_officer |
| POE-ASMT-027 | Support observation records | internal_assessor, rpl_assessor, external_assessor, attachment_supervisor |
| POE-ASMT-028 | Support product checklists | internal_assessor, rpl_assessor, external_assessor, trainer |
| POE-ASMT-029 | Support oral-question records | trainer, internal_assessor, rpl_assessor, qa_officer |
| POE-ASMT-030 | Support evidence sufficiency checklists | internal_assessor, rpl_assessor, internal_verifier, trainer |
| POE-ASMT-031 | Support task-level feedback | trainer, internal_assessor, rpl_assessor |
| POE-ASMT-032 | Support assessment scheduling references | programme_coordinator, centre_manager, trainer, internal_assessor |
| POE-ASMT-033 | Support reasonable adjustment records | programme_coordinator, centre_manager, internal_assessor, registrar |
| POE-ASMT-034 | Preserve confidential assessment materials | any authenticated actor (object-level checks inside) |
| POE-ASMT-035 | Separate formative assessment records from summative decisions | any authenticated actor (object-level checks inside) |
| POE-ASMT-036 | Support assessment tool review and retirement | qa_officer, internal_verifier, programme_coordinator |
| POE-ASMT-037 | Prevent unapproved tool versions from being used in controlled workflows | any authenticated actor (object-level checks inside) |
| POE-ASSR-001 | Assign authorised assessors to portfolios | programme_coordinator, centre_manager |
| POE-ASSR-002 | Validate assessor permissions and applicable qualifications | any authenticated actor (object-level checks inside) |
| POE-ASSR-003 | Support assessor workload management | programme_coordinator, centre_manager, qa_officer |
| POE-ASSR-004 | Support assessment queues | programme_coordinator, centre_manager, qa_officer |
| POE-ASSR-005 | Support evidence-by-evidence review | internal_assessor, rpl_assessor, external_assessor |
| POE-ASSR-006 | Support unit-by-unit review | internal_assessor, rpl_assessor, internal_verifier |
| POE-ASSR-007 | Support criterion-by-criterion review | internal_assessor, rpl_assessor, external_assessor |
| POE-ASSR-008 | Support structured review checklists | internal_assessor, rpl_assessor, external_assessor, internal_verifier |
| POE-ASSR-009 | Support evidence acceptance decisions | internal_assessor, rpl_assessor |
| POE-ASSR-010 | Support evidence return for correction | internal_assessor, rpl_assessor |
| POE-ASSR-011 | Support evidence rejection with documented reasons | internal_assessor, rpl_assessor |
| POE-ASSR-012 | Support requests for supplementary evidence | internal_assessor, rpl_assessor |
| POE-ASSR-013 | Support requests for practical demonstration | internal_assessor, rpl_assessor |
| POE-ASSR-014 | Support requests for clarification or questioning | internal_assessor, rpl_assessor, student |
| POE-ASSR-015 | Support assessor annotations | internal_assessor, rpl_assessor, external_assessor |
| POE-ASSR-016 | Support assessor feedback | internal_assessor, rpl_assessor, external_assessor, trainer |
| POE-ASSR-017 | Support assessment interview records | internal_assessor, rpl_assessor |
| POE-ASSR-018 | Support assessor declarations | internal_assessor, rpl_assessor, external_assessor |
| POE-ASSR-019 | Support reassessment recommendations | internal_assessor, rpl_assessor |
| POE-ASSR-020 | Support unit-level competence recommendations | internal_assessor, rpl_assessor |
| POE-ASSR-021 | Support not-yet-competent or equivalent applicable outcomes | internal_assessor, rpl_assessor, external_assessor |
| POE-ASSR-022 | Support approved body-specific outcome vocabularies | any authenticated actor (object-level checks inside) |
| POE-ASSR-023 | Support assessor handover | programme_coordinator, centre_manager, qa_officer |
| POE-ASSR-024 | Prevent unauthorised self-approval | any authenticated actor (object-level checks inside) |
| POE-ASSR-025 | Preserve assessor decision history | internal_assessor, rpl_assessor, external_assessor, internal_verifier, qa_officer |
| POE-ASSR-026 | Support conflict-of-interest declarations | internal_assessor, rpl_assessor, external_assessor, internal_verifier, programme_coordinator |
| POE-ASSR-027 | Support reassignment when conflicts are identified | programme_coordinator, centre_manager, qa_officer |
| POE-ASSR-028 | Support assessor workload and turnaround reports | programme_coordinator, qa_officer, centre_manager, institution_admin |
| POE-ASSR-029 | Support feedback acknowledgement by learners | student |
| POE-ASSR-030 | Separate assessor recommendations from final authorised decisions | internal_assessor, internal_verifier, programme_coordinator, rpl_assessor |
| POE-AUD-001 | Generate a cryptographic hash for each stored evidence version | any authenticated actor (object-level checks inside) |
| POE-AUD-003 | Record evidence-version relationships | any authenticated actor (object-level checks inside) |
| POE-AUD-006 | Record changes to evidence metadata | any authenticated actor (object-level checks inside) |
| POE-AUD-007 | Record mappings added or removed | any authenticated actor (object-level checks inside) |
| POE-AUD-009 | Record verification and moderation decisions | internal_verifier, external_verifier, qa_officer |
| POE-AUD-010 | Record portfolio submissions and exports | any authenticated actor (object-level checks inside) |
| POE-AUD-012 | Detect unexpected changes to stored evidence | qa_officer, system_admin, auditor, internal_verifier |
| POE-AUD-013 | Preserve approved submission snapshots | auditor, qa_officer, internal_verifier, registrar |
| POE-AUD-014 | Maintain traceable references between evidence and decisions | qa_officer, auditor, internal_verifier, system_admin |
| POE-AUD-015 | Support audit-log export for authorised reviewers | auditor, qa_officer, institution_admin, system_admin |
| POE-AUD-016 | Support evidence-retention and disposal audit trails | registrar, institution_admin, qa_officer |
| POE-AUD-017 | Support documented legal holds | institution_admin, qa_officer, registrar, auditor |
| POE-AUD-019 | Support integrity verification of exported packages | any authenticated actor (object-level checks inside) |
| POE-AUD-020 | Ensure timestamps are stored consistently and displayed in the configured timezone | any authenticated actor (object-level checks inside) |
| POE-CDACC-001 | Configure a TVET CDACC assessment-body profile | qa_officer, institution_admin, programme_coordinator |
| POE-CDACC-002 | Map portfolios to applicable CDACC qualification records | programme_coordinator, registrar, qa_officer |
| POE-CDACC-004 | Import approved curriculum and unit metadata | programme_coordinator, qa_officer, institution_admin |
| POE-CDACC-005 | Track the source and version of imported standards | qa_officer, programme_coordinator, auditor |
| POE-CDACC-006 | Support continuous PoE compilation during training | any authenticated actor (object-level checks inside) |
| POE-CDACC-008 | Support evidence compilation before summative assessment | any authenticated actor (object-level checks inside) |
| POE-CDACC-009 | Support the applicable practical assessment evidence workflow | internal_assessor, external_assessor, centre_manager |
| POE-CDACC-013 | Support applicable internal assessor reports | internal_assessor |
| POE-CDACC-015 | Support applicable external assessment preparation | centre_manager, programme_coordinator, internal_assessor |
| POE-CDACC-017 | Generate configurable CDACC-oriented evidence indexes | any authenticated actor (object-level checks inside) |
| POE-CDACC-018 | Generate configurable assessment summary reports | any authenticated actor (object-level checks inside) |
| POE-CDACC-019 | Record the assessment series and candidate reference where applicable | registrar, centre_manager, programme_coordinator |
| POE-CDACC-021 | Track required assessment documentation | centre_manager, programme_coordinator, registrar, qa_officer |
| POE-CDACC-023 | Record corrective action following an evidence-gap review | internal_assessor, trainer, programme_coordinator |
| POE-CDACC-026 | Support controlled export of candidate evidence packs | registrar, programme_coordinator, centre_manager, institution_admin |
| POE-CDACC-028 | Support a documented manual submission process if no approved API is available | registrar, centre_manager, programme_coordinator |
| POE-CDACC-029 | Record actual submission references only when a submission is confirmed | registrar, programme_coordinator, centre_manager |
| POE-CDACC-030 | Never claim direct CDACC portal integration without a verified, authorised interface | any authenticated actor (object-level checks inside) |
| POE-CONT-001 | Record continuous assessment events | trainer, internal_assessor |
| POE-CONT-003 | Track evidence against performance criteria | student, trainer, internal_assessor, programme_coordinator |
| POE-CONT-005 | Record learner improvement actions | trainer, internal_assessor, student |
| POE-CONT-006 | Record reassessment opportunities | trainer, internal_assessor, programme_coordinator |
| POE-CONT-009 | Track evidence required from workplace learning | any authenticated actor (object-level checks inside) |
| POE-CONT-010 | Generate progress summaries by unit | any authenticated actor (object-level checks inside) |
| POE-CONT-011 | Generate cumulative evidence records | any authenticated actor (object-level checks inside) |
| POE-CONT-012 | Record trainer observations over time | trainer, internal_assessor, programme_coordinator |
| POE-CONT-014 | Record assessment attendance where applicable | trainer, internal_assessor, programme_coordinator |
| POE-CONT-016 | Support unit completion review | internal_assessor, trainer, rpl_assessor, programme_coordinator |
| POE-CONT-017 | Distinguish learning activity completion from competence | any authenticated actor (object-level checks inside) |
| POE-CONT-019 | Support configurable readiness checks | any authenticated actor (object-level checks inside) |
| POE-CONT-020 | Preserve the history of reassessment and remediation | any authenticated actor (object-level checks inside) |
| POE-CORE-001 | Create a portfolio for each learner and applicable programme | programme_coordinator, registrar, institution_admin |
| POE-CORE-002 | Support multiple portfolios per learner when required by programme or assessment rules | programme_coordinator, registrar, institution_admin |
| POE-CORE-003 | Assign globally unique portfolio identifiers | any authenticated actor (object-level checks inside) |
| POE-CORE-004 | Associate portfolios with student registration numbers | registrar, programme_coordinator, institution_admin, student, trainer |
| POE-CORE-005 | Associate portfolios with programme and qualification identifiers | programme_coordinator, registrar, institution_admin |
| POE-CORE-006 | Associate portfolios with qualification level and curriculum version | programme_coordinator, registrar, institution_admin, trainer |
| POE-CORE-007 | Associate portfolios with units or modules of competency | programme_coordinator, registrar, trainer |
| POE-CORE-008 | Support portfolio creation from approved programme templates | student, trainer, programme_coordinator, registrar |
| POE-CORE-009 | Support controlled portfolio template versioning | programme_coordinator, qa_officer, institution_admin |
| POE-CORE-011 | Support draft, active, submitted, under-review, returned, verified, archived and withdrawn states | any authenticated actor (object-level checks inside) |
| POE-CORE-012 | Enforce valid state transitions | any authenticated actor (object-level checks inside) |
| POE-CORE-013 | Record portfolio creation and modification history | any authenticated actor (object-level checks inside) |
| POE-CORE-014 | Maintain learner ownership and authorised institutional access | programme_coordinator, registrar, institution_admin, qa_officer, auditor |
| POE-CORE-015 | Support portfolio cloning from templates without copying another learner's private evidence | programme_coordinator, trainer, institution_admin |
| POE-CORE-016 | Support programme transfers with authorised portfolio reassignment | programme_coordinator, registrar, institution_admin |
| POE-CORE-017 | Preserve historical evidence when programme requirements change | programme_coordinator, qa_officer, registrar |
| POE-CORE-018 | Support portfolio closure and controlled reopening | programme_coordinator, registrar, institution_admin |
| POE-CORE-019 | Support portfolio completeness indicators | any authenticated actor (object-level checks inside) |
| POE-CORE-020 | Support portfolio-level audit summaries | internal_verifier, qa_officer, auditor, institution_admin, internal_assessor |
| POE-DEC-001 | Support configurable assessment-body outcome vocabularies | institution_admin, qa_officer, programme_coordinator, system_admin |
| POE-DEC-002 | Support competent/not-yet-competent outcomes where applicable | internal_assessor, rpl_assessor, external_assessor, internal_verifier |
| POE-DEC-003 | Support other outcomes only where authorised by the applicable scheme | internal_assessor, internal_verifier, qa_officer, programme_coordinator |
| POE-DEC-004 | Record the decision-maker and decision timestamp | internal_assessor, rpl_assessor, internal_verifier, programme_coordinator |
| POE-DEC-005 | Record criterion-level decisions where required | internal_assessor, rpl_assessor, external_assessor |
| POE-DEC-006 | Record unit-level decisions | internal_assessor, rpl_assessor, external_assessor, internal_verifier |
| POE-DEC-007 | Record evidence supporting each decision | internal_assessor, rpl_assessor, internal_verifier, qa_officer |
| POE-DEC-008 | Record decision rationale | internal_assessor, rpl_assessor, external_assessor, internal_verifier |
| POE-DEC-009 | Support authorised reassessment decisions | programme_coordinator, internal_assessor, internal_verifier |
| POE-DEC-010 | Support documented review of assessment decisions | internal_verifier, qa_officer |
| POE-DEC-011 | Support controlled decision corrections | internal_verifier, qa_officer, programme_coordinator, institution_admin |
| POE-DEC-012 | Maintain a full decision history | any authenticated actor (object-level checks inside) |
| POE-DEC-014 | Submit results as pending recommendations where approval is required | internal_assessor, internal_verifier, registrar |
| POE-DEC-015 | Preserve the official gradebook as the authoritative grade record when configured by institutional policy | registrar, qa_officer, institution_admin, system_admin |
| POE-DEC-016 | Prevent unapproved PoE outcomes from overwriting official grades | any authenticated actor (object-level checks inside) |
| POE-DEC-017 | Reconcile PoE decisions with the official gradebook | registrar, qa_officer, institution_admin |
| POE-DEC-018 | Detect inconsistent or missing result records | qa_officer, internal_verifier, registrar, auditor |
| POE-DEC-019 | Support authorised result-export workflows | registrar, qa_officer, institution_admin |
| POE-DEC-020 | Never issue an official qualification or certification solely because a portfolio is marked complete | any authenticated actor (object-level checks inside) |
| POE-EVID-002 | Upload photographs and image sequences | student, trainer, attachment_supervisor, internal_assessor |
| POE-EVID-003 | Upload video evidence | student, trainer, attachment_supervisor, internal_assessor |
| POE-EVID-004 | Upload audio evidence | student, trainer, internal_assessor, rpl_assessor |
| POE-EVID-005 | Upload spreadsheets and structured data | student, trainer, internal_assessor |
| POE-EVID-006 | Upload source files and digital work products | student, trainer |
| POE-EVID-007 | Record physical artefacts that cannot be uploaded | student, trainer, internal_assessor, attachment_supervisor |
| POE-EVID-009 | Record demonstrations performed in approved practical environments | trainer, internal_assessor, student, attachment_supervisor |
| POE-EVID-010 | Capture trainer-observed practical activities | trainer |
| POE-EVID-011 | Capture assessor-observed practical activities | internal_assessor, rpl_assessor, external_assessor |
| POE-EVID-012 | Capture workplace supervisor observations | attachment_supervisor, employer_rep |
| POE-EVID-013 | Capture third-party evidence and testimonials | student, trainer, internal_assessor, attachment_supervisor |
| POE-EVID-014 | Capture project reports and completed assignments | student, trainer, internal_assessor |
| POE-EVID-015 | Capture relevant written assessment scripts | trainer, internal_assessor, programme_coordinator, registrar |
| POE-EVID-016 | Capture completed observation checklists | trainer, internal_assessor, attachment_supervisor, rpl_assessor |
| POE-EVID-017 | Capture completed product checklists | trainer, internal_assessor, attachment_supervisor |
| POE-EVID-018 | Capture relevant marked scripts and feedback | trainer, internal_assessor, internal_verifier |
| POE-EVID-019 | Capture approved VBL activity records | trainer, internal_assessor, programme_coordinator, system_admin |
| POE-EVID-020 | Capture approved simulation outputs | trainer, internal_assessor, programme_coordinator |
| POE-EVID-021 | Capture live-session practical evidence where permitted | internal_assessor, trainer, rpl_assessor, external_assessor |
| POE-EVID-022 | Capture workplace logs and activity records | student, attachment_supervisor |
| POE-EVID-023 | Capture scanned signed documents | student, trainer, registrar, internal_assessor, attachment_supervisor |
| POE-EVID-024 | Support multiple evidence items for one criterion | internal_assessor, trainer, internal_verifier, student |
| POE-EVID-025 | Support one evidence item mapped to multiple criteria | student, trainer, internal_assessor |
| POE-EVID-026 | Add an evidence title and description | any authenticated actor (object-level checks inside) |
| POE-EVID-027 | Record the evidence creation date | student, trainer, internal_assessor, attachment_supervisor |
| POE-EVID-028 | Record the evidence collection date | any authenticated actor (object-level checks inside) |
| POE-EVID-029 | Record the relevant activity and context | any authenticated actor (object-level checks inside) |
| POE-EVID-030 | Record the learner's contribution to team work | any authenticated actor (object-level checks inside) |
| POE-EVID-031 | Record the evidence creator and source | any authenticated actor (object-level checks inside) |
| POE-EVID-032 | Record the collection method | any authenticated actor (object-level checks inside) |
| POE-EVID-033 | Record supporting instructions and assessment conditions | internal_assessor, trainer, student |
| POE-EVID-034 | Support evidence annotations | any authenticated actor (object-level checks inside) |
| POE-EVID-036 | Support accessible descriptions for images and media | any authenticated actor (object-level checks inside) |
| POE-EVID-037 | Validate allowed file types and sizes | any authenticated actor (object-level checks inside) |
| POE-EVID-038 | Support resumable uploads where technically feasible | any authenticated actor (object-level checks inside) |
| POE-EVID-040 | Support evidence drafts and staged submissions | student, trainer, attachment_supervisor |
| POE-EVID-041 | Prevent accidental replacement of previously submitted evidence | student, trainer, attachment_supervisor |
| POE-EVID-042 | Support withdrawal and resubmission under controlled rules | student, trainer |
| POE-EVID-043 | Record evidence submission timestamps | any authenticated actor (object-level checks inside) |
| POE-EVID-045 | Generate a unique evidence identifier | any authenticated actor (object-level checks inside) |
| POE-EVID-046 | Support evidence grouping by unit and folio | any authenticated actor (object-level checks inside) |
| POE-EVID-047 | Support evidence tagging | student, trainer, internal_assessor |
| POE-EVID-048 | Support evidence search and filtering | any authenticated actor (object-level checks inside) |
| POE-EVID-049 | Support evidence download according to permissions | any authenticated actor (object-level checks inside) |
| POE-EVID-050 | Support evidence export with its metadata | student, trainer, internal_assessor, internal_verifier, qa_officer, registrar |
| POE-FOL-001 | Generate an ordered portfolio index | any authenticated actor (object-level checks inside) |
| POE-FOL-002 | Generate a configurable cover page | any authenticated actor (object-level checks inside) |
| POE-FOL-003 | Generate a table of contents | any authenticated actor (object-level checks inside) |
| POE-FOL-004 | Generate a folio sheet for each evidence group | any authenticated actor (object-level checks inside) |
| POE-FOL-005 | Generate unit-specific portfolio sections | any authenticated actor (object-level checks inside) |
| POE-FOL-006 | Generate criterion-level evidence indexes | any authenticated actor (object-level checks inside) |
| POE-FOL-009 | Support configurable folio templates | programme_coordinator, qa_officer, institution_admin |
| POE-FOL-014 | Support a list of abbreviations where useful | any authenticated actor (object-level checks inside) |
| POE-FOL-015 | Support appendices and supplementary material | student, trainer, internal_assessor |
| POE-FOL-016 | Identify missing mandatory portfolio sections | any authenticated actor (object-level checks inside) |
| POE-FOL-017 | Identify broken evidence references | any authenticated actor (object-level checks inside) |
| POE-FOL-018 | Preview the complete portfolio | any authenticated actor (object-level checks inside) |
| POE-FOL-019 | Generate accessible printable views | any authenticated actor (object-level checks inside) |
| POE-FOL-020 | Generate a manifest of all included evidence | any authenticated actor (object-level checks inside) |
| POE-FOL-021 | Record portfolio assembly version | any authenticated actor (object-level checks inside) |
| POE-FOL-025 | Prevent an exported portfolio from silently changing after approval | any authenticated actor (object-level checks inside) |
| POE-ID-001 | Capture the learner's official names | registrar, programme_coordinator, student, institution_admin |
| POE-ID-002 | Link the learner to the institutional student record | registrar, programme_coordinator, institution_admin |
| POE-ID-003 | Store the relevant registration or candidate number | registrar, programme_coordinator, centre_manager, student |
| POE-ID-004 | Link the approved qualification and course codes | registrar, programme_coordinator, institution_admin |
| POE-ID-005 | Link the relevant competency-unit identifiers | registrar, programme_coordinator, institution_admin, trainer |
| POE-ID-006 | Support an approved learner photograph where required | student, registrar, programme_coordinator |
| POE-ID-007 | Support applicable assessment-centre identification | registrar, centre_manager, programme_coordinator |
| POE-ID-008 | Capture portfolio opening and submission dates | any authenticated actor (object-level checks inside) |
| POE-ID-009 | Generate a configurable portfolio title page | any authenticated actor (object-level checks inside) |
| POE-ID-010 | Validate required identity fields before submission | any authenticated actor (object-level checks inside) |
| POE-ID-012 | Preserve the history of identity corrections | registrar, programme_coordinator, institution_admin |
| POE-ID-013 | Prevent unauthorised alteration of candidate identifiers | any authenticated actor (object-level checks inside) |
| POE-ID-014 | Support approved candidate-number changes with complete audit history | registrar, system_admin |
| POE-ID-015 | Minimise personal information in exported portfolio copies | any authenticated actor (object-level checks inside) |
| POE-INT-012 | Use idempotent ingestion operations | any authenticated actor (object-level checks inside) |
| POE-INT-016 | Support validated CSV and spreadsheet imports | programme_coordinator, registrar, qa_officer, institution_admin |
| POE-INT-019 | Provide integration health checks | any authenticated actor (object-level checks inside) |
| POE-INT-024 | Provide reconciliation reports for mismatched records | system_admin, qa_officer, registrar, programme_coordinator |
| POE-MAP-001 | Maintain a qualification registry | programme_coordinator, qa_officer, institution_admin, registrar |
| POE-MAP-002 | Maintain a programme and curriculum registry | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-003 | Maintain units or modules of competency | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-004 | Maintain learning outcomes | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-005 | Maintain occupational standards and their versions | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-006 | Maintain elements of competency where applicable | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-007 | Maintain performance criteria | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-008 | Maintain required knowledge and understanding | trainer, internal_assessor, programme_coordinator, qa_officer |
| POE-MAP-009 | Maintain required practical skills | trainer, internal_assessor, programme_coordinator, qa_officer |
| POE-MAP-010 | Maintain critical aspects of competence | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-011 | Maintain required assessment conditions | programme_coordinator, qa_officer, internal_assessor, trainer |
| POE-MAP-012 | Maintain evidence guides and evidence requirements | any authenticated actor (object-level checks inside) |
| POE-MAP-013 | Map each evidence item to one or more applicable criteria | student, trainer, internal_assessor |
| POE-MAP-015 | Identify performance criteria with no supporting evidence | any authenticated actor (object-level checks inside) |
| POE-MAP-016 | Identify evidence items that have no valid competency mapping | any authenticated actor (object-level checks inside) |
| POE-MAP-017 | Support clustered units where permitted | programme_coordinator, trainer, internal_assessor |
| POE-MAP-018 | Prevent unintended omission of required units | any authenticated actor (object-level checks inside) |
| POE-MAP-019 | Track curriculum version against each portfolio | programme_coordinator, qa_officer, registrar, institution_admin |
| POE-MAP-020 | Support approved mapping changes with historical preservation | internal_assessor, internal_verifier, programme_coordinator |
| POE-MAP-021 | Support configurable competency coverage thresholds | any authenticated actor (object-level checks inside) |
| POE-MAP-022 | Distinguish coverage from verified competence | any authenticated actor (object-level checks inside) |
| POE-MAP-023 | Display a competency coverage matrix | any authenticated actor (object-level checks inside) |
| POE-MAP-024 | Generate unit-by-unit evidence coverage reports | any authenticated actor (object-level checks inside) |
| POE-MAP-025 | Generate programme-level competency completion reports | programme_coordinator, qa_officer, registrar, institution_admin, internal_verifier |
| POE-MAP-026 | Support mapping imports from validated CSV or spreadsheet templates | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-027 | Validate imported curriculum codes and relationships | programme_coordinator, qa_officer, institution_admin |
| POE-MAP-028 | Maintain mapping approval and change history | internal_verifier, qa_officer, programme_coordinator |
| POE-NITA-001 | Configure a separate NITA assessment-body profile | qa_officer, institution_admin, programme_coordinator |
| POE-NITA-003 | Support qualification-pack imports from validated official sources | programme_coordinator, qa_officer, institution_admin |
| POE-NITA-008 | Support candidate trade and grade references where applicable | registrar, centre_manager, programme_coordinator |
| POE-NITA-009 | Support candidate registration-document checklists | centre_manager, registrar, programme_coordinator |
| POE-NITA-011 | Support applicable trade-testing booking references | centre_manager, registrar |
| POE-NITA-012 | Support testing-series and scheduled-test references | centre_manager, programme_coordinator |
| POE-NITA-013 | Support applicable examiner assignments | centre_manager, programme_coordinator |
| POE-NITA-016 | Support practical task instructions | internal_assessor, trainer, qa_officer |
| POE-NITA-018 | Support technical drawings and specifications where applicable | internal_assessor, trainer, qa_officer |
| POE-NITA-019 | Support measurement and inspection records where applicable | internal_assessor, trainer, centre_manager |
| POE-NITA-020 | Support task completion checklists | internal_assessor, trainer |
| POE-NITA-021 | Support materials and equipment records where relevant | internal_assessor, trainer, centre_manager |
| POE-NITA-023 | Support safety checklist records | internal_assessor, trainer, centre_manager, attachment_supervisor |
| POE-NITA-025 | Support applicable oral and theoretical assessment records | internal_assessor, trainer |
| POE-NITA-027 | Support examiner submission of assessment results for authorised review | internal_assessor, external_assessor |
| POE-NITA-028 | Support result verification workflow | internal_verifier, qa_officer, registrar, internal_assessor |
| POE-NITA-029 | Support authorised result reconciliation | registrar, qa_officer, centre_manager |
| POE-NITA-030 | Support candidate result-status tracking | registrar, centre_manager, programme_coordinator |
| POE-NITA-034 | Support testing-centre readiness records | centre_manager, qa_officer, programme_coordinator |
| POE-NITA-038 | Support NITA-specific evidence export templates | qa_officer, registrar, institution_admin |
| POE-NITA-039 | Support manual workflows when direct integration is unavailable | centre_manager, registrar, programme_coordinator |
| POE-NITA-040 | Never represent MEASUR as a NITA-approved testing centre or imply that LMS results constitute official NITA certification without authorisation | any authenticated actor (object-level checks inside) |
| POE-NOT-001 | Notify learners when a portfolio is created | any authenticated actor (object-level checks inside) |
| POE-NOT-002 | Notify learners of missing required evidence | any authenticated actor (object-level checks inside) |
| POE-NOT-003 | Notify learners of upcoming deadlines | any authenticated actor (object-level checks inside) |
| POE-NOT-004 | Notify learners when evidence is returned | any authenticated actor (object-level checks inside) |
| POE-NOT-005 | Notify learners of review decisions | any authenticated actor (object-level checks inside) |
| POE-NOT-006 | Notify assessors of assigned portfolios | any authenticated actor (object-level checks inside) |
| POE-NOT-007 | Notify assessors of new submissions | any authenticated actor (object-level checks inside) |
| POE-NOT-008 | Notify verifiers of assigned sampling tasks | any authenticated actor (object-level checks inside) |
| POE-NOT-010 | Notify authorised users of integration failures | any authenticated actor (object-level checks inside) |
| POE-NOT-011 | Support email notifications through existing services | system_admin, programme_coordinator, qa_officer |
| POE-NOT-012 | Support in-app notifications | system_admin, programme_coordinator, qa_officer, student, internal_assessor, internal_verifier, trainer |
| POE-NOT-013 | Support SMS through an approved configured provider | system_admin, programme_coordinator, qa_officer |
| POE-NOT-014 | Support configurable notification templates | any authenticated actor (object-level checks inside) |
| POE-NOT-015 | Support notification preferences where permitted | any authenticated actor (object-level checks inside) |
| POE-NOT-016 | Record notification delivery status where available | any authenticated actor (object-level checks inside) |
| POE-NOT-017 | Retry transient delivery failures safely | any authenticated actor (object-level checks inside) |
| POE-NOT-018 | Prevent duplicate notifications during retries | any authenticated actor (object-level checks inside) |
| POE-NOT-019 | Support escalation for overdue actions | any authenticated actor (object-level checks inside) |
| POE-NOT-020 | Avoid exposing sensitive evidence in notification content | any authenticated actor (object-level checks inside) |
| POE-OPS-003 | Apply appropriate database indexes | system_admin, qa_officer, auditor |
| POE-OPS-004 | Paginate portfolio lists and evidence searches | any authenticated actor (object-level checks inside) |
| POE-OPS-006 | Apply rate limits to sensitive endpoints | any authenticated actor (object-level checks inside) |
| POE-OPS-007 | Record application errors without leaking sensitive data | any authenticated actor (object-level checks inside) |
| POE-OPS-009 | Monitor upload failures | system_admin, qa_officer |
| POE-OPS-015 | Support database migration verification | system_admin, qa_officer, auditor |
| POE-OPS-018 | Support configurable retention for operational logs | system_admin, auditor, qa_officer |
| POE-OPS-023 | Document capacity assumptions and measured performance | system_admin, qa_officer, institution_admin |
| POE-OPS-024 | Avoid claiming a concurrency limit has been validated without load-test results | any authenticated actor (object-level checks inside) |
| POE-QUAL-002 | Assess evidence sufficiency against configured criteria | internal_assessor, internal_verifier, rpl_assessor, trainer |
| POE-QUAL-003 | Assess evidence currency against applicable rules | internal_assessor, internal_verifier, rpl_assessor, qa_officer |
| POE-QUAL-005 | Record the assessor's reasoning for evidence-quality decisions | internal_assessor, rpl_assessor, internal_verifier |
| POE-QUAL-006 | Provide configurable evidence-quality checklists | internal_assessor, internal_verifier, rpl_assessor, qa_officer |
| POE-QUAL-007 | Support manual authenticity verification | internal_assessor, rpl_assessor, internal_verifier |
| POE-QUAL-008 | Support authorised identity confirmation | internal_assessor, rpl_assessor, registrar, centre_manager |
| POE-QUAL-009 | Detect duplicate file hashes within authorised scopes | any authenticated actor (object-level checks inside) |
| POE-QUAL-011 | Support metadata consistency checks | internal_assessor, internal_verifier, qa_officer, rpl_assessor |
| POE-QUAL-012 | Record original source and provenance | internal_assessor, internal_verifier, trainer, qa_officer, student |
| POE-QUAL-014 | Require contribution statements for applicable team projects | any authenticated actor (object-level checks inside) |
| POE-QUAL-015 | Support employer or supervisor confirmation | attachment_supervisor, employer_rep |
| POE-QUAL-016 | Support assessor questioning to confirm learner understanding | internal_assessor, rpl_assessor, external_assessor |
| POE-QUAL-017 | Support follow-up demonstrations when evidence is insufficient | internal_assessor, rpl_assessor |
| POE-QUAL-018 | Record authenticity concerns and their resolution | internal_assessor, rpl_assessor, internal_verifier, qa_officer |
| POE-QUAL-019 | Flag suspected alteration without automatically declaring misconduct | any authenticated actor (object-level checks inside) |
| POE-QUAL-020 | Support documented evidence rejection reasons | internal_assessor, rpl_assessor, internal_verifier |
| POE-QUAL-021 | Support evidence-quality remediation tasks | internal_assessor, internal_verifier, trainer, student, programme_coordinator |
| POE-QUAL-024 | Distinguish missing evidence from rejected evidence | any authenticated actor (object-level checks inside) |
| POE-QUAL-025 | Maintain an evidence-quality decision history | internal_assessor, internal_verifier, qa_officer, trainer |
| POE-QUAL-026 | Support authorised manual overrides with reasons | internal_assessor, internal_verifier, qa_officer |
| POE-QUAL-027 | Support evidence acceptance criteria by assessment body | internal_assessor, internal_verifier, qa_officer, rpl_assessor |
| POE-QUAL-028 | Produce evidence-quality summaries | any authenticated actor (object-level checks inside) |
| POE-QUAL-029 | Support evidence source verification where technically available | internal_verifier, qa_officer, internal_assessor, system_admin |
| POE-QUAL-030 | Ensure automated flags never independently determine competence | any authenticated actor (object-level checks inside) |
| POE-REF-004 | Allow learners to connect evidence to performance criteria | student |
| POE-REF-006 | Allow learners to document challenges and corrective actions | student |
| POE-REF-008 | Allow learners to attach supporting references | student, trainer |
| POE-REF-009 | Allow assessors to comment on reflections | internal_assessor, rpl_assessor, trainer, internal_verifier |
| POE-REF-010 | Preserve submitted reflections as versioned records | student |
| POE-REF-011 | Support configurable reflection templates | student, trainer |
| POE-REF-012 | Distinguish learner-authored content from AI assistance | any authenticated actor (object-level checks inside) |
| POE-REP-001 | Provide learner portfolio dashboards | any authenticated actor (object-level checks inside) |
| POE-REP-003 | Provide assessor review dashboards | internal_assessor, rpl_assessor, programme_coordinator |
| POE-REP-004 | Provide internal verifier dashboards | internal_verifier, qa_officer |
| POE-REP-005 | Provide authorised institutional oversight dashboards | qa_officer, institution_admin, registrar, programme_coordinator, auditor |
| POE-REP-006 | Report portfolio completion status | qa_officer, programme_coordinator, registrar, institution_admin, internal_verifier, trainer |
| POE-REP-007 | Report missing evidence by unit | any authenticated actor (object-level checks inside) |
| POE-REP-009 | Report evidence-quality outcomes | qa_officer, programme_coordinator, internal_verifier, centre_manager, auditor |
| POE-REP-010 | Report submissions awaiting review | qa_officer, programme_coordinator, centre_manager, internal_assessor, institution_admin |
| POE-REP-012 | Report remediation tasks | qa_officer, programme_coordinator, internal_verifier, institution_admin |
| POE-REP-013 | Report verification sampling results | internal_verifier, qa_officer |
| POE-REP-014 | Report assessment decisions by programme | qa_officer, programme_coordinator, registrar, institution_admin, internal_verifier |
| POE-REP-016 | Report evidence sources and provenance | qa_officer, internal_verifier, programme_coordinator, internal_assessor, institution_admin |
| POE-REP-019 | Report curriculum-version coverage | qa_officer, programme_coordinator, registrar, institution_admin |
| POE-REP-020 | Report retention and archival actions | qa_officer, auditor, institution_admin, registrar |
| POE-REP-021 | Support authorised CSV exports | qa_officer, registrar, programme_coordinator, institution_admin, internal_verifier, auditor |
| POE-REP-022 | Support spreadsheet exports | qa_officer, programme_coordinator, internal_verifier, centre_manager, auditor, registrar |
| POE-REP-023 | Support PDF reports | qa_officer, programme_coordinator, internal_verifier, centre_manager, auditor, registrar |
| POE-REP-024 | Apply row-level permissions to reports | any authenticated actor (object-level checks inside) |
| POE-REP-025 | Support privacy-safe aggregate reporting | qa_officer, programme_coordinator, registrar, institution_admin, auditor |
| POE-REP-026 | Support configurable date ranges | any authenticated actor (object-level checks inside) |
| POE-REP-027 | Support filtering by qualification, unit and cohort | qa_officer, programme_coordinator, internal_verifier, centre_manager, auditor, registrar, trainer |
| POE-REP-028 | Support report generation audit records | any authenticated actor (object-level checks inside) |
| POE-REP-030 | Prevent unapproved reports from presenting provisional outcomes as official results | any authenticated actor (object-level checks inside) |
| POE-RPL-001 | Support a configurable RPL portfolio workflow | rpl_assessor, programme_coordinator, student |
| POE-RPL-002 | Record the applicable RPL pathway and policy | rpl_assessor, programme_coordinator, registrar, student |
| POE-RPL-003 | Capture the candidate's declaration of prior learning | student, rpl_assessor |
| POE-RPL-004 | Capture workplace experience references | student, rpl_assessor |
| POE-RPL-005 | Capture prior training and qualification evidence | rpl_assessor, student |
| POE-RPL-006 | Capture work samples and practical evidence | student, rpl_assessor |
| POE-RPL-007 | Map prior evidence to applicable competency criteria | rpl_assessor, student, programme_coordinator |
| POE-RPL-008 | Identify evidence gaps | rpl_assessor, internal_assessor, programme_coordinator |
| POE-RPL-009 | Support assessor interviews | rpl_assessor, internal_assessor |
| POE-RPL-010 | Support practical challenge assessments | rpl_assessor |
| POE-RPL-011 | Support evidence verification and authenticity checks | rpl_assessor, internal_verifier |
| POE-RPL-012 | Record assessor recommendations | rpl_assessor |
| POE-RPL-013 | Record authorised RPL decisions | programme_coordinator, internal_verifier, qa_officer |
| POE-RPL-014 | Support supplementary assessment | rpl_assessor, programme_coordinator |
| POE-RPL-015 | Preserve the RPL decision trail | rpl_assessor, programme_coordinator, internal_verifier, qa_officer |
| POE-RPL-016 | Enforce applicable assessment-body eligibility rules | rpl_assessor, programme_coordinator, registrar |
| POE-RPL-017 | Prevent RPL outcomes from bypassing required external assessment | any authenticated actor (object-level checks inside) |
| POE-RPL-018 | Generate RPL evidence summaries | rpl_assessor, internal_verifier, qa_officer, programme_coordinator |
| POE-SEC-003 | Support student-specific portfolio permissions | student |
| POE-SEC-004 | Support trainer and assessor permissions | trainer, internal_assessor, rpl_assessor, external_assessor |
| POE-SEC-005 | Support verifier permissions | internal_verifier, external_verifier |
| POE-SEC-006 | Support authorised institutional administrator permissions | institution_admin, system_admin |
| POE-SEC-008 | Apply least-privilege access by default | qa_officer, auditor, institution_admin, system_admin |
| POE-SEC-009 | Prevent cross-learner evidence disclosure | any authenticated actor (object-level checks inside) |
| POE-SEC-011 | Validate ownership before viewing or downloading evidence | any authenticated actor (object-level checks inside) |
| POE-SEC-013 | Use short-lived, permission-checked download links where appropriate | any authenticated actor (object-level checks inside) |
| POE-SEC-014 | Validate uploads and reject disallowed file types | any authenticated actor (object-level checks inside) |
| POE-SEC-017 | Record access to sensitive evidence | any authenticated actor (object-level checks inside) |
| POE-SEC-020 | Protect audit logs against ordinary-user modification | any authenticated actor (object-level checks inside) |
| POE-SEC-021 | Support session-expiry and reauthentication policies | any authenticated actor (object-level checks inside) |
| POE-SEC-024 | Apply configurable retention policies | registrar, institution_admin, qa_officer, system_admin |
| POE-SEC-026 | Support authorised personal-data access and correction requests | registrar, institution_admin, qa_officer |
| POE-SEC-027 | Support privacy incident investigation | qa_officer, institution_admin, system_admin |
| POE-SEC-028 | Support controlled redaction | any authenticated actor (object-level checks inside) |
| POE-SEC-029 | Prevent evidence from being publicly accessible by default | any authenticated actor (object-level checks inside) |
| POE-SEC-031 | Protect sensitive employer and third-party information | internal_assessor, internal_verifier, qa_officer, programme_coordinator, attachment_supervisor, student, trainer |
| POE-SEC-032 | Enforce applicable consent and lawful-processing requirements | any authenticated actor (object-level checks inside) |
| POE-SEC-034 | Support security incident alerts | system_admin, qa_officer, auditor |
| POE-SEC-035 | Test access controls for horizontal and vertical privilege escalation | qa_officer, system_admin, auditor |
| POE-STO-004 | Support configurable file-size limits | any authenticated actor (object-level checks inside) |
| POE-STO-007 | Support approved evidence compression without modifying originals | system_admin, qa_officer |
| POE-STO-008 | Generate downloadable portfolio packages | registrar, programme_coordinator, institution_admin, student |
| POE-STO-010 | Include competency mappings in exports | qa_officer, internal_verifier, registrar, programme_coordinator, auditor, internal_assessor |
| POE-STO-013 | Support configurable export redaction | registrar, programme_coordinator, institution_admin |
| POE-STO-014 | Support long-term archival formats where feasible | system_admin, qa_officer, registrar |
| POE-STO-018 | Ensure evidence storage is included in backup planning | system_admin, institution_admin, qa_officer, auditor |
| POE-STO-019 | Test restoration of representative portfolios | system_admin, qa_officer |
| POE-STO-022 | Record archive and restore operations | system_admin, registrar, institution_admin |
| POE-STO-023 | Prevent orphaned files during record deletion or rollback | system_admin, qa_officer |
| POE-STO-024 | Ensure backups and exports preserve access restrictions | system_admin, qa_officer, registrar |
| POE-SUB-001 | Provide a portfolio readiness checklist | student, trainer, internal_assessor, programme_coordinator |
| POE-SUB-002 | Identify missing required evidence | any authenticated actor (object-level checks inside) |
| POE-SUB-003 | Identify unmapped performance criteria | student, trainer, internal_assessor, programme_coordinator |
| POE-SUB-004 | Identify incomplete folio sections | student, trainer, internal_assessor, programme_coordinator |
| POE-SUB-005 | Identify required declarations that are missing | student, trainer, internal_assessor, programme_coordinator |
| POE-SUB-006 | Identify unreviewed evidence-quality warnings | student, trainer, internal_assessor, programme_coordinator |
| POE-SUB-007 | Support learner submission of a portfolio snapshot | student |
| POE-SUB-008 | Freeze the submitted version against silent edits | internal_verifier, qa_officer, auditor, internal_assessor, system_admin |
| POE-SUB-009 | Record the submitting learner and timestamp | student |
| POE-SUB-010 | Generate a submission receipt | student |
| POE-SUB-011 | Assign submissions to authorised reviewers | programme_coordinator, centre_manager |
| POE-SUB-012 | Support review queues and workload allocation | internal_assessor, programme_coordinator, centre_manager, rpl_assessor |
| POE-SUB-013 | Support requests for additional evidence | internal_assessor, rpl_assessor, external_assessor |
| POE-SUB-014 | Support partial returns for correction | internal_assessor, rpl_assessor |
| POE-SUB-015 | Support resubmission and version comparison | any authenticated actor (object-level checks inside) |
| POE-SUB-016 | Preserve all submitted versions | internal_assessor, internal_verifier, qa_officer, auditor, registrar |
| POE-SUB-017 | Support deadline and overdue tracking | any authenticated actor (object-level checks inside) |
| POE-SUB-018 | Support authorised deadline extensions | programme_coordinator, registrar, centre_manager |
| POE-SUB-019 | Support documented submission exceptions | programme_coordinator, registrar, centre_manager |
| POE-SUB-020 | Notify learners of review outcomes | internal_assessor, rpl_assessor, programme_coordinator, system_admin |
| POE-SUB-021 | Notify reviewers when resubmissions arrive | system_admin, programme_coordinator, student |
| POE-SUB-022 | Track unresolved remediation actions | programme_coordinator, internal_assessor, qa_officer, trainer |
| POE-SUB-023 | Support final readiness review | programme_coordinator, internal_assessor, qa_officer |
| POE-SUB-024 | Prevent submission-state changes by unauthorised users | any authenticated actor (object-level checks inside) |
| POE-TST-029 | Require human review of regulatory mappings | qa_officer, institution_admin |
| POE-VBL-002 | Link VBL practical activities to competency criteria | programme_coordinator, qa_officer, internal_assessor |
| POE-VBL-003 | Import approved activity-completion records | system_admin, programme_coordinator, trainer |
| POE-VBL-004 | Link simulated business documents to learner evidence | trainer, internal_assessor, student, system_admin |
| POE-VBL-005 | Link accounting exercises and financial records to evidence criteria | any authenticated actor (object-level checks inside) |
| POE-VBL-006 | Link simulated business meetings to communication and teamwork criteria | trainer, internal_assessor, system_admin |
| POE-VBL-007 | Link presentations and business reports to applicable criteria | trainer, internal_assessor, system_admin |
| POE-VBL-008 | Link role-play outcomes to approved assessment tasks | trainer, internal_assessor, system_admin |
| POE-VBL-009 | Link simulated customer-service activities to applicable criteria | trainer, internal_assessor, system_admin |
| POE-VBL-010 | Link inventory and purchasing exercises to relevant competencies | any authenticated actor (object-level checks inside) |
| POE-VBL-011 | Link bookkeeping and reconciliation outputs to relevant competencies | any authenticated actor (object-level checks inside) |
| POE-VBL-012 | Link approved practical demonstrations to evidence records | trainer, internal_assessor, system_admin |
| POE-VBL-013 | Record the source activity and its unique identifier | any authenticated actor (object-level checks inside) |
| POE-VBL-014 | Preserve evidence source timestamps and provenance | system_admin, qa_officer, internal_assessor, internal_verifier |
| POE-VBL-015 | Distinguish simulated evidence from real workplace evidence | any authenticated actor (object-level checks inside) |
| POE-VBL-016 | Require assessor review when a task requires demonstrated competence | internal_assessor, trainer, system_admin, qa_officer |
| POE-VBL-017 | Prevent simulation completion alone from automatically establishing competence | any authenticated actor (object-level checks inside) |
| POE-VBL-018 | Support approved evidence exports from the VBL | system_admin, programme_coordinator |
| POE-VBL-019 | Handle unavailable or failed VBL integrations safely | any authenticated actor (object-level checks inside) |
| POE-VBL-020 | Prevent duplicate evidence ingestion | system_admin, qa_officer, internal_assessor |
| POE-VER-001 | Assign internal verifiers | qa_officer, programme_coordinator |
| POE-VER-002 | Verify verifier permissions and qualifications where required | qa_officer, programme_coordinator, centre_manager, institution_admin |
| POE-VER-003 | Create internal verification plans | qa_officer, internal_verifier |
| POE-VER-004 | Define verification sampling strategies | internal_verifier, qa_officer |
| POE-VER-005 | Select portfolios for sampling | internal_verifier, qa_officer, external_verifier |
| POE-VER-006 | Select evidence items for sampling | internal_verifier, qa_officer |
| POE-VER-007 | Sample across assessors and units | internal_verifier, qa_officer, external_verifier |
| POE-VER-008 | Record verification criteria | internal_verifier, qa_officer |
| POE-VER-009 | Verify evidence authenticity, validity, currency and sufficiency | internal_verifier, external_verifier |
| POE-VER-010 | Review assessment decisions for consistency | internal_verifier, qa_officer |
| POE-VER-011 | Record verifier findings | internal_verifier, external_verifier, qa_officer |
| POE-VER-012 | Record corrective actions | internal_verifier, qa_officer |
| POE-VER-013 | Assign corrective actions to responsible staff | internal_verifier, qa_officer, programme_coordinator |
| POE-VER-014 | Track corrective-action completion | internal_verifier, qa_officer, programme_coordinator, institution_admin |
| POE-VER-015 | Support verifier approval or return decisions | internal_verifier |
| POE-VER-016 | Support moderation meetings | internal_verifier, qa_officer, programme_coordinator |
| POE-VER-017 | Record moderation minutes and attendance | internal_verifier, qa_officer, programme_coordinator, external_verifier |
| POE-VER-018 | Record disagreements between assessors and verifiers | internal_verifier, external_verifier, qa_officer |
| POE-VER-019 | Escalate unresolved assessment disputes | internal_verifier, qa_officer, programme_coordinator |
| POE-VER-020 | Record verifier declarations | internal_verifier, external_verifier |
| POE-VER-021 | Preserve verification history | internal_verifier, external_verifier, qa_officer, auditor |
| POE-VER-022 | Produce internal verification reports | internal_verifier, qa_officer |
| POE-VER-023 | Support external verifier access under controlled permissions | external_verifier, qa_officer, programme_coordinator |
| POE-VER-024 | Prevent the original assessment record from being silently overwritten | internal_verifier, qa_officer, internal_assessor, programme_coordinator |
| POE-VER-025 | Support independent review of revised decisions | internal_verifier, external_verifier, qa_officer |
| POE-VER-026 | Track recurring quality issues by assessor or programme | qa_officer, internal_verifier, institution_admin |
| POE-VER-027 | Support verification sampling outcomes and follow-up | internal_verifier, qa_officer, programme_coordinator |
| POE-VER-028 | Support configurable escalation rules | qa_officer, programme_coordinator, institution_admin |
| POE-VER-029 | Record verifier recommendations separately from final outcomes | internal_verifier, external_verifier, qa_officer, programme_coordinator |
| POE-VER-030 | Support closure of verification actions with evidence | internal_verifier, qa_officer |
| POE-WORK-001 | Link evidence to an industrial attachment placement | student, trainer, internal_assessor, attachment_supervisor |
| POE-WORK-002 | Link evidence to an approved employer or workplace | student, trainer, internal_assessor, programme_coordinator |
| POE-WORK-003 | Record the learner's placement period | programme_coordinator, student, attachment_supervisor |
| POE-WORK-004 | Record workplace supervisor details | programme_coordinator, student, attachment_supervisor |
| POE-WORK-005 | Record workplace supervisor authorisation | any authenticated actor (object-level checks inside) |
| POE-WORK-006 | Support workplace activity logs | student, attachment_supervisor, trainer, internal_assessor |
| POE-WORK-007 | Support daily or periodic work records | student, attachment_supervisor, trainer |
| POE-WORK-008 | Support supervisor observation checklists | attachment_supervisor, employer_rep |
| POE-WORK-009 | Support supervisor feedback | attachment_supervisor, employer_rep |
| POE-WORK-010 | Support employer confirmation of learner contribution | employer_rep, attachment_supervisor, internal_assessor |
| POE-WORK-011 | Support evidence of completed workplace tasks | student, attachment_supervisor, internal_assessor, trainer |
| POE-WORK-012 | Support confidential employer evidence | internal_assessor, internal_verifier, qa_officer, programme_coordinator, registrar |
| POE-WORK-013 | Support employer-approved redaction | attachment_supervisor, employer_rep, internal_assessor, registrar |
| POE-WORK-014 | Support workplace assessment visits | programme_coordinator, internal_assessor, centre_manager |
| POE-WORK-015 | Support visit reports and follow-up actions | internal_assessor, trainer, programme_coordinator, qa_officer |
| POE-WORK-016 | Support workplace evidence linked to criteria | internal_assessor, trainer, student, programme_coordinator |
| POE-WORK-017 | Support competency sign-offs by authorised assessors | internal_assessor, rpl_assessor, external_assessor |
| POE-WORK-018 | Support placement completion reports | programme_coordinator, internal_assessor, attachment_supervisor, trainer |
| POE-WORK-019 | Support discrepancies between learner and supervisor records | internal_assessor, programme_coordinator, attachment_supervisor, trainer |
| POE-WORK-020 | Preserve workplace evidence provenance and approvals | internal_verifier, qa_officer, auditor, internal_assessor |
