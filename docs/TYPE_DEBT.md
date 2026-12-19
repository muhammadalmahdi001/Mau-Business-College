# Type debt found by the first real type-check (A42)

Before A42 nobody could run `tsc` here (Prisma types could not be generated and the project needs ~3 GB of heap). A42 found a way (see CODEMAP.md > Environment) and ran the whole backend: **A42 files: 0 errors. Older files: 123 errors in 56 files**, listed below. Most are Prisma `select`/`include` on relations or fields that do not exist, which fail at runtime with a Prisma validation error, so each is a real bug to fix, not noise. A42 already fixed 6 runtime crashes (appeals, courses, me, live-classes, cba-service, exam-service reads) and the schema (5 one-line models Prisma rejected).

Re-run: `cd backend && NODE_OPTIONS=--max-old-space-size=3000 node_modules/.bin/tsc --noEmit -p . > /tmp/tsc.log; grep -c 'error TS' /tmp/tsc.log`

## src/routes/registry-perf40.ts (14)
- L24 TS2739: Type '{ key: string; title: string; description: string; stages: Stage[]; durationSec: number; peakUsers: numb
- L25 TS2739: Type '{ k6: string; autocannon: string; filename: string; }' is missing the following properties from type 'Pr
- L29 TS2739: Type '{ key: string; title: string; description: string; stages: Stage[]; durationSec: number; peakUsers: numb
- L30 TS2739: Type '{ k6: string; autocannon: string; filename: string; }' is missing the following properties from type 'Pr
- L31 TS2322: Type '{ broke: false; capacityUsers: number; note: string; firstFailingUsers?: undefined; failedOn?: undefined
- L34 TS2739: Type '{ key: string; title: string; description: string; stages: Stage[]; durationSec: number; peakUsers: numb
- …and 8 more
## src/routes/trainer-self.ts (8)
- L54 TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
- L59 TS2345: Argument of type 'Set<string | undefined>' is not assignable to parameter of type 'ReadonlySet<string>'.
- L150 TS2322: Type '(string | undefined)[]' is not assignable to type 'string[] | FieldRef<"User", "String[]"> | undefined'.
- L154 TS2345: Argument of type '{ studentId: string; userId: string | undefined; fullName: string; lastLoginAt: Date | null;
- L154 TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
- L397 TS2322: Type '(string | undefined)[]' is not assignable to type 'string[] | FieldRef<"User", "String[]"> | undefined'.
- …and 2 more
## src/lib/digital-book-provider-service.ts (5)
- L16 TS2339: Property 'publisher' does not exist on type '{ isbn: string; title: string; author: string | null; publisher: 
- L16 TS2339: Property 'publisher' does not exist on type '{ isbn: string; title: string; author: string | null; publisher: 
- L16 TS2339: Property 'publicationDate' does not exist on type '{ isbn: string; title: string; author: string | null; publi
- L17 TS2339: Property 'title' does not exist on type '{ isbn: string; title: string; author: string | null; publisher: stri
- L17 TS2339: Property 'author' does not exist on type '{ isbn: string; title: string; author: string | null; publisher: str
## src/lib/exam-invigilator-service.ts (5)
- L15 TS2561: Object literal may only specify known properties, but 'assessment' does not exist in type 'ExamInvigilatorAssi
- L16 TS2551: Property 'assessment' does not exist on type '{ userId: string; id: string; role: string; createdAt: Date; sta
- L16 TS2551: Property 'assessment' does not exist on type '{ userId: string; id: string; role: string; createdAt: Date; sta
- L16 TS2551: Property 'assessment' does not exist on type '{ userId: string; id: string; role: string; createdAt: Date; sta
- L37 TS2322: Type '{ assessment: { select: { title: true; scheduledAt: true; durationMinutes: true; }; }; }' is not assigna
## src/lib/reminder-jobs.ts (5)
- L124 TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
- L124 TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
- L124 TS2322: Type 'string | undefined' is not assignable to type 'string'.
- L153 TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
- L154 TS2322: Type 'string | undefined' is not assignable to type 'string'.
## src/routes/courses.ts (5)
- L46 TS2322: Type '{ readonly status: "SENT"; readonly OR: readonly [{ readonly scheduledAt: null; }, { readonly scheduledA
- L71 TS2339: Property 'modules' does not exist on type '{ title: string; id: string; unitId: string; trainerId: string | nu
- L84 TS2339: Property 'modules' does not exist on type '{ title: string; id: string; unitId: string; trainerId: string | nu
- L153 TS2339: Property 'announcements' does not exist on type '{ title: string; id: string; unitId: string; trainerId: strin
- L831 TS2322: Type '{ status: "SENT"; OR: readonly [{ readonly scheduledAt: null; }, { readonly scheduledAt: { readonly lte:
## src/routes/registry-fdb.ts (5)
- L36 TS2345: Argument of type '{ questionId: string; value?: unknown; }[]' is not assignable to parameter of type '{ questi
- L40 TS2345: Argument of type '{ questionId: string; value?: unknown; }[]' is not assignable to parameter of type '{ questi
- L44 TS2345: Argument of type '{ questionId: string; value?: unknown; }[]' is not assignable to parameter of type '{ questi
- L51 TS2345: Argument of type '{ questionId: string; value?: unknown; }[]' is not assignable to parameter of type 'Answer[]
- L55 TS2345: Argument of type '{ questionId: string; value?: unknown; }[]' is not assignable to parameter of type '{ questi
## src/lib/analytics-data-quality-validation-service.ts (4)
- L8 TS2345: Argument of type '{ by: ("studentId" | "unitId" | "semester")[]; having: { id: { _count: { gt: number; }; }; }
- L17 TS2339: Property 'reduce' does not exist on type '"Error: If you provide \"take\", you also need to provide \"orderBy\
- L17 TS7006: Parameter 's' implicitly has an 'any' type.
- L17 TS7006: Parameter 'd' implicitly has an 'any' type.
## src/lib/simple-pdf.ts (4)
- L7 TS2345: Argument of type 'string[][]' is not assignable to parameter of type 'string[]'.
- L11 TS2339: Property 'forEach' does not exist on type 'string'.
- L11 TS7006: Parameter 'cell' implicitly has an 'any' type.
- L11 TS7006: Parameter 'ci' implicitly has an 'any' type.
## src/routes/self-service-2.ts (4)
- L105 TS2322: Type '{ status: "SENT"; OR: readonly [{ readonly scheduledAt: null; }, { readonly scheduledAt: { readonly lte:
- L108 TS2551: Property 'course' does not exist on type '{ title: string; id: string; createdAt: Date; updatedAt: Date; train
- L108 TS2551: Property 'course' does not exist on type '{ title: string; id: string; createdAt: Date; updatedAt: Date; train
- L108 TS2551: Property 'course' does not exist on type '{ title: string; id: string; createdAt: Date; updatedAt: Date; train
## src/lib/assessor-auth-service.ts (3)
- L17 TS2345: Argument of type '{ by: "gradedById"[]; where: { gradedById: { not: null; }; }; _count: { _all: true; }; take:
- L17 TS2339: Property 'map' does not exist on type '"Error: If you provide \"take\", you also need to provide \"orderBy\""'
- L17 TS7006: Parameter 'g' implicitly has an 'any' type.
## src/lib/course-review-workflow-service.ts (3)
- L20 TS2339: Property 'length' does not exist on type '{ published: number; unreviewed: number; lessons: { title: string; i
- L20 TS2339: Property 'length' does not exist on type '{ published: number; unreviewed: number; lessons: { title: string; i
- L21 TS2339: Property 'length' does not exist on type '{ published: number; unreviewed: number; lessons: { title: string; i
## src/lib/delegated-administration-service.ts (3)
- L23 TS18048: 'd' is possibly 'undefined'.
- L23 TS18048: 'd' is possibly 'undefined'.
- L23 TS18048: 'd' is possibly 'undefined'.
## src/lib/exam-service.ts (3)
- L417 TS18047: 'a' is possibly 'null'.
- L417 TS18047: 'a' is possibly 'null'.
- L417 TS18047: 'a' is possibly 'null'.
## src/lib/assignment-export-service.ts (2)
- L11 TS2353: Object literal may only specify known properties, and 'fullName' does not exist in type 'UserSelect<DefaultArg
- L15 TS2339: Property 'fullName' does not exist on type '{ email: string; id: string; phone: string | null; moodleUserId: n
## src/lib/curriculum-coverage-db.ts (2)
- L231 TS2345: Argument of type 'PrismaClient<PrismaClientOptions, never, DefaultArgs>' is not assignable to parameter of typ
- L281 TS2345: Argument of type 'Omit<PrismaClient<PrismaClientOptions, never, DefaultArgs>, "$connect" | "$disconnect" | "$o
## src/lib/learning-resource-quality-service.ts (2)
- L17 TS2345: Argument of type 'Subject' is not assignable to parameter of type 'Subj'.
- L21 TS2345: Argument of type 'Subject' is not assignable to parameter of type 'Subj'.
## src/lib/portfolio-review-service.ts (2)
- L48 TS2353: Object literal may only specify known properties, and 'name' does not exist in type 'UserSelect<DefaultArgs>'.
- L54 TS2339: Property 'verifications' does not exist on type '{ title: string; studentId: string; id: string; description: 
## src/lib/quality-review-service.ts (2)
- L365 TS2353: Object literal may only specify known properties, and 'createdAt' does not exist in type 'AssessmentOrderByWit
- L365 TS2551: Property 'course' does not exist on type '{ title: string; type: AssessmentType; id: string; courseId: string;
## src/lib/search-index-update-service.ts (2)
- L12 TS7034: Variable 'res' implicitly has type 'any[]' in some locations where its type cannot be determined.
- L12 TS7005: Variable 'res' implicitly has an 'any[]' type.
## src/lib/video-resource-provider-service.ts (2)
- L13 TS2339: Property 'title' does not exist on type '{ videoUrl: string; title: string; provider: string | null; durationM
- L13 TS2339: Property 'provider' does not exist on type '{ videoUrl: string; title: string; provider: string | null; durati
## src/routes/assignments-v2.ts (2)
- L601 TS2353: Object literal may only specify known properties, and 'fullName' does not exist in type 'UserSelect<DefaultArg
- L601 TS2339: Property 'fullName' does not exist on type '{ email: string; id: string; phone: string | null; moodleUserId: n
## src/routes/live-classes.ts (2)
- L89 TS2345: Argument of type '(e: { student: { userId: string; }; }) => { userId: string; channel: string; title: string; 
- L403 TS2322: Type '{ studentId: string; userId: string | undefined; fullName: string; studentNumber: string; }[]' is not as
## src/routes/registry-qbn.ts (2)
- L46 TS2352: Conversion of type 'readonly ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "TRAINER", "PROG
- L50 TS2352: Conversion of type 'readonly ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "TRAINER", "PROG
## src/lib/accessible-alternative-service.ts (1)
- L12 TS2339: Property 'id' does not exist on type '{ kind: string; }'.
## src/lib/assessor-dashboard-service.ts (1)
- L15 TS2352: Conversion of type '{ id: string; feedback: string | null; vblResultId: string | null; assessmentId: string | 
## src/lib/assigned-class-listing-service.ts (1)
- L11 TS2561: Object literal may only specify known properties, but 'course' does not exist in type 'TrainerHandoverSelect<D
## src/lib/attendance-service.ts (1)
- L104 TS2345: Argument of type '{ sessionDate: Date; status: string; present: boolean; fullName: string; studentNumber: stri
## src/lib/bounce-handling-service.ts (1)
- L21 TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
## src/lib/calendar-permission-service.ts (1)
- L20 TS2345: Argument of type '"owner" | ShareLevel | null' is not assignable to parameter of type '"owner" | ShareLevel'.
## src/lib/cba-service.ts (1)
- L155 TS2345: Argument of type 'Omit<PrismaClient<PrismaClientOptions, never, DefaultArgs>, "$connect" | "$disconnect" | "$o
## src/lib/certificate-share-service.ts (1)
- L32 TS2322: Type '{}' is not assignable to type 'never'.
## src/lib/change-approval-core.ts (1)
- L62 TS2322: Type 'string | null | undefined' is not assignable to type 'string | undefined'.
## src/lib/course-announcement-service.ts (1)
- L14 TS2322: Type '(string | undefined)[]' is not assignable to type 'string[]'.
## src/lib/course-backup-service.ts (1)
- L13 TS2353: Object literal may only specify known properties, and 'createdAt' does not exist in type 'AssessmentOrderByWit
## src/lib/email-verification-service.ts (1)
- L12 TS2554: Expected 1 arguments, but got 0.
## src/lib/exam-reminder-service.ts (1)
- L15 TS2345: Argument of type 'Date | null' is not assignable to parameter of type 'Date'.
## src/lib/examiner-evidence-review-service.ts (1)
- L35 TS2561: Object literal may only specify known properties, but 'course' does not exist in type 'ExaminerAssignmentWhere
## src/lib/examiner-identity-service.ts (1)
- L22 TS18047: 'm' is possibly 'null'.
## src/lib/horizontal-scaling-validation-service.ts (1)
- L6 TS18048: 'r.rows' is possibly 'undefined'.
## src/lib/iam-signin-core.ts (1)
- L31 TS2367: This comparison appears to be unintentional because the types '"ok" | "grace"' and '"code_required"' have no o
## src/lib/learning-calendar-service.ts (1)
- L28 TS2345: Argument of type '{ uid: string; kind: "live_class"; title: string; courseTitle: string; startsAt: Date; endsA
## src/lib/locale-service.ts (1)
- L14 TS2339: Property 'isDefault' does not exist on type '{ name: string; dateFormat: string; timeFormat: string; currency:
## src/lib/privileged-access-review-service.ts (1)
- L16 TS2322: Type '"SERVICE_ACCOUNT"' is not assignable to type 'Role'.
## src/lib/sso-login-service.ts (1)
- L21 TS2304: Cannot find name 'JsonWebKey'.
## src/lib/test-data-protection-service.ts (1)
- L29 TS2783: 'environment' is specified more than once, so this usage will be overwritten.
## src/lib/urgent-announcement-service.ts (1)
- L15 TS2339: Property 'announcement' does not exist on type '{ ok: false; status: number; message: string; } | { recipients
## src/lib/workplace-assignment-service.ts (1)
- L98 TS2345: Argument of type 'Omit<PrismaClient<PrismaClientOptions, never, DefaultArgs>, "$connect" | "$disconnect" | "$o
## src/routes/exams.ts (1)
- L423 TS2345: Argument of type '(CalendarAssessment & Record<string, any>) | { courseTitle: string; unitTitle: string; title
## src/routes/integrations.ts (1)
- L28 TS2345: Argument of type '{ name: string; configured: boolean; }[]' is not assignable to parameter of type 'Repository
## src/routes/integrity.ts (1)
- L43 TS2322: Type 'string[]' is not assignable to type 'Role[] | FieldRef<"User", "Role[]"> | undefined'.
## src/routes/registry-adm39.ts (1)
- L75 TS2345: Argument of type '{ key: string; reason: string; value?: any; }' is not assignable to parameter of type '{ key
## src/routes/registry-assignments.ts (1)
- L86 TS2352: Conversion of type 'readonly ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "TRAINER", "PROGRAMME_COORDINATOR"]' to
## src/routes/registry-data37.ts (1)
- L14 TS2739: Type '{ entity: string; label: string; columns: { name: string; required: boolean; example: string; help: stri
## src/routes/registry-quiz.ts (1)
- L45 TS2322: Type '{ language: string; tests?: { expected: string; input: string; name?: string | undefined; hidden?: boole
## src/routes/registry-trn.ts (1)
- L104 TS2345: Argument of type '{ assignedToUserId: string | null; dueAt: Date | null; kind: string; body: string; pinned?: 
