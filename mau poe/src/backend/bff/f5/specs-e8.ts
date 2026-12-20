import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import * as F from "./fields";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Batch F11 (eighth part): configuration and security checks. A person setting up a rule fills in a labelled table
 * and the rule is checked before anything depends on it. The data-quality scan reads every stored portfolio and
 * evidence item itself. */

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const csv = (t: unknown): string[] =>
  String(t ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const slug = (t: string) =>
  t
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const ADMINS = ["admin"] as const;
const ADMIN_QA = ["admin", "coordinator"] as const;

const MIME_CHOICES: Array<[string, string]> = [
  ["application/pdf", "PDF"],
  ["image/jpeg", "JPEG photo"],
  ["image/png", "PNG picture"],
  ["video/mp4", "MP4 video"],
  ["audio/mpeg", "MP3 audio"],
  ["audio/mp4", "M4A audio"],
  ["text/csv", "CSV spreadsheet"],
  ["application/zip", "ZIP bundle"],
];

export const SPECS_E8: Feature[] = [
  /* ------------------------------------------------------------------ files and evidence */
  {
    code: "POE-ADM-004",
    screen: "settings",
    group: "files",
    title: "Evidence types the college accepts",
    personas: [...ADMINS],
    purpose:
      "Checks the list of evidence types: file types, size limits, and whether each needs a description, picture description or transcript.",
    fields: [
      F.rows("types", "Evidence types", [
        F.text("label", "Name shown to learners"),
        F.many("acceptedMimes", "File types accepted", MIME_CHOICES),
        F.num("maxMB", "Largest file (MB)", { min: 1, max: 2048 }),
        F.yes("requiresDescription", "A description is required"),
        F.yes("requiresAltText", "A picture description is required"),
        F.yes("requiresTranscript", "A transcript is required"),
        F.yes("observed", "Must be observed by staff"),
      ]),
    ],
    build: (v) => ({
      types: v.types.map((t: any) => ({
        key: slug(t.label),
        label: t.label,
        acceptedMimes: t.acceptedMimes,
        maxMB: t.maxMB,
        requiresDescription: !!t.requiresDescription,
        requiresAltText: !!t.requiresAltText,
        requiresTranscript: !!t.requiresTranscript,
        observed: !!t.observed,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The evidence types are consistent.",
        "The list needs changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      types: [
        {
          label: "Photograph",
          acceptedMimes: ["image/jpeg", "image/png"],
          maxMB: 10,
          requiresDescription: true,
          requiresAltText: true,
        },
      ],
    }),
  },
  {
    code: "POE-ADM-005",
    screen: "settings",
    group: "files",
    title: "File size and type policy",
    personas: [...ADMINS],
    purpose:
      "Checks the upload policy: the biggest file, which file types are allowed in each category, scanning, and each learner’s storage allowance.",
    fields: [
      F.num("maxBytes", "Largest file (bytes)", { min: 1, initial: 209715200 }),
      F.num("quotaPerLearnerMB", "Storage for each learner (MB)", { min: 1, initial: 2048 }),
      F.yes("scanRequired", "Every upload is scanned for harmful files", { initial: true }),
      F.rows("allowed", "Allowed file types by category", [
        F.text("category", "Category", { help: "For example image, video, document." }),
        F.text("extensions", "File endings", {
          help: "Separate with commas, for example jpg, png.",
        }),
      ]),
    ],
    build: (v) => ({
      policy: {
        maxBytes: v.maxBytes,
        quotaPerLearnerMB: v.quotaPerLearnerMB,
        scanRequired: !!v.scanRequired,
        allowed: Object.fromEntries(v.allowed.map((r: any) => [r.category, csv(r.extensions)])),
      },
    }),
    summarise: (o: any) =>
      yesNo(o.valid, "The policy is sound.", "The policy needs changes.", undefined, [
        ...(list("To fix", o.problems) ?? []),
        ...(list("Worth a look", o.warnings) ?? []),
      ]),
    sample: () => ({
      maxBytes: 209715200,
      quotaPerLearnerMB: 2048,
      scanRequired: true,
      allowed: [{ category: "image", extensions: "jpg, png" }],
    }),
  },
  {
    code: "POE-ADM-010",
    screen: "settings",
    group: "files",
    title: "How long records are kept",
    personas: ["admin", "coordinator"],
    purpose:
      "Checks the retention policy for each kind of record: how many years, the legal reason, who approves disposal and whether a legal hold overrides it.",
    fields: [
      F.rows("policy", "Retention rules", [
        F.text("recordClass", "Kind of record"),
        F.num("retentionYears", "Years kept", { min: 1, max: 100 }),
        F.text("basis", "Legal or policy reason", { help: "At least 10 characters." }),
        F.text("sourceReference", "Where the rule is written"),
        F.text("disposalApprovalRoles", "Who approves disposal", {
          help: "Roles separated by commas.",
        }),
        F.yes("legalHoldOverrides", "A legal hold overrides disposal", { initial: true }),
      ]),
    ],
    build: (v) => ({
      policy: v.policy.map((p: any, i: number) => ({
        id: `RET-${i + 1}`,
        recordClass: p.recordClass,
        retentionYears: p.retentionYears,
        basis: p.basis,
        disposalApprovalRoles: csv(p.disposalApprovalRoles),
        legalHoldOverrides: !!p.legalHoldOverrides,
        sourceReference: p.sourceReference,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The retention policy is complete.",
        "The policy needs changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      policy: [
        {
          recordClass: "Learner portfolios",
          retentionYears: 7,
          basis: "Awarding body requires seven years",
          sourceReference: "College records policy 4.2",
          disposalApprovalRoles: "registrar",
          legalHoldOverrides: true,
        },
      ],
    }),
  },

  /* ------------------------------------------------------------------ rules and workflows */
  {
    code: "POE-ADM-006",
    screen: "settings",
    group: "standards",
    title: "Outcome words for an awarding body",
    personas: ["admin", "coordinator"],
    purpose:
      "Checks a set of outcome words (for example Competent, Not yet competent) and says whether it is verified against the body’s own documents.",
    fields: [
      F.text("id", "Name of this set"),
      F.text("bodyId", "Awarding body"),
      F.text("version", "Version"),
      F.text("sourceReference", "Where the words come from"),
      F.text("verifiedBy", "Checked by", { required: false }),
      F.rows("outcomes", "Outcome words", [
        F.text("value", "Short code", { help: "Lowercase letters and underscores." }),
        F.text("label", "Word shown"),
        F.yes("competent", "Counts as competent"),
        F.yes("final", "Is a final outcome"),
      ]),
    ],
    build: (v) => ({
      vocabulary: {
        id: v.id,
        bodyId: v.bodyId,
        version: v.version,
        sourceReference: v.sourceReference,
        verifiedBy: v.verifiedBy || undefined,
        outcomes: v.outcomes.map((o: any) => ({
          value: o.value,
          label: o.label,
          competent: !!o.competent,
          final: !!o.final,
        })),
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `Valid. Status: ${o.status}.`,
        "The outcome words need changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      id: "cdacc-outcomes",
      bodyId: "CDACC",
      version: "2024",
      sourceReference: "CDACC assessment guide 3.1",
      verifiedBy: "QA officer",
      outcomes: [
        { value: "competent", label: "Competent", competent: true, final: true },
        { value: "not_yet_competent", label: "Not yet competent", competent: false, final: true },
      ],
    }),
  },
  {
    code: "POE-ADM-007",
    screen: "settings",
    group: "rules",
    title: "Approval workflow",
    personas: [...ADMINS, "coordinator"],
    purpose:
      "Checks an approval workflow step by step: every step reachable, no dead ends, and a different person at each step where one is required.",
    fields: [
      F.text("id", "Workflow name"),
      F.text("start", "First step"),
      F.lines("terminal", "Final steps", {
        help: "Where the workflow ends, for example approved or rejected.",
      }),
      F.rows("steps", "Steps", [
        F.text("id", "Step name"),
        F.text("role", "Role who does it"),
        F.text("next", "Steps it can lead to", { required: false, help: "Separate with commas." }),
        F.text("differentFrom", "Must be a different person from", {
          required: false,
          help: "Step names, separated by commas.",
        }),
      ]),
    ],
    build: (v) => ({
      workflow: {
        id: v.id,
        start: v.start,
        terminal: v.terminal,
        steps: v.steps.map((s: any) => ({
          id: s.id,
          role: s.role,
          next: csv(s.next),
          requiresDifferentPersonFrom: csv(s.differentFrom),
        })),
      },
    }),
    summarise: (o: any) =>
      yesNo(o.valid, "The workflow is sound.", "The workflow has problems.", undefined, [
        ...(list("Steps that can never be reached", o.unreachable) ?? []),
        ...(list("Steps that lead nowhere", o.deadEnds) ?? []),
        ...(list("To fix", o.problems) ?? []),
      ]),
    sample: () => ({
      id: "portfolio-approval",
      start: "assess",
      terminal: ["approved", "rejected"],
      steps: [
        { id: "assess", role: "internal_assessor", next: "verify" },
        {
          id: "verify",
          role: "internal_verifier",
          next: "approved, rejected",
          differentFrom: "assess",
        },
        { id: "approved", role: "registrar" },
        { id: "rejected", role: "registrar" },
      ],
    }),
  },
  {
    code: "POE-ADM-008",
    screen: "settings",
    group: "rules",
    title: "Review and remediation deadlines",
    personas: ["admin", "coordinator"],
    purpose:
      "Checks the deadline settings: days to review, days to fix findings by severity, the appeal window, resubmission limit and reminder schedule.",
    fields: [
      F.num("reviewSlaDays", "Days to review a submission", { min: 1, max: 90, initial: 14 }),
      F.num("minorDays", "Days to fix a minor finding", { min: 1, max: 365, initial: 60 }),
      F.num("majorDays", "Days to fix a major finding", { min: 1, max: 365, initial: 30 }),
      F.num("criticalDays", "Days to fix a critical finding", { min: 1, max: 365, initial: 7 }),
      F.num("appealWindowDays", "Days to lodge an appeal", { min: 1, max: 365, initial: 14 }),
      F.num("resubmissionLimit", "Times evidence may be resubmitted", {
        min: 0,
        max: 20,
        initial: 3,
      }),
      F.lines("reminderDays", "Remind this many days before a deadline", {
        help: "One number per line, for example 7, 3, 1.",
      }),
      F.num("extensionMaxDays", "Longest extension (days)", { min: 0, max: 180, initial: 14 }),
    ],
    build: (v) => ({
      config: {
        reviewSlaDays: v.reviewSlaDays,
        remediationDays: { minor: v.minorDays, major: v.majorDays, critical: v.criticalDays },
        appealWindowDays: v.appealWindowDays,
        resubmissionLimit: v.resubmissionLimit,
        reminderDays: (v.reminderDays ?? []).map(Number).filter((d: number) => Number.isFinite(d)),
        extensionMaxDays: v.extensionMaxDays,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The deadlines are consistent.",
        "The deadlines need changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      reviewSlaDays: 14,
      minorDays: 60,
      majorDays: 30,
      criticalDays: 7,
      appealWindowDays: 14,
      resubmissionLimit: 3,
      reminderDays: ["7", "3", "1"],
      extensionMaxDays: 14,
    }),
  },
  {
    code: "POE-ADM-009",
    screen: "settings",
    group: "rules",
    title: "Sampling rules for verification",
    personas: ["admin", "coordinator", "verifier"],
    purpose:
      "Checks the rules that decide how many portfolios are sampled for verification, including extra sampling of new assessors.",
    fields: [
      F.num("baseRatePct", "Share of portfolios sampled (%)", { min: 1, max: 100, initial: 10 }),
      F.num("minPerAssessor", "Fewest per assessor", { min: 0, max: 50, initial: 2 }),
      F.num("newAssessorBoostPct", "Extra for new assessors (%)", {
        min: 0,
        max: 100,
        initial: 20,
      }),
      F.num("maxRatePct", "Most that can be sampled (%)", { min: 1, max: 100, initial: 50 }),
      F.many("stratifyBy", "Spread the sample across", [
        ["assessor", "Assessors"],
        ["unit", "Units"],
        ["programme", "Programmes"],
        ["learner_cohort", "Learner cohorts"],
      ]),
      F.yes("reproducibleSeed", "Make the sample repeatable so it can be checked", {
        initial: true,
      }),
    ],
    build: (v) => ({
      rules: {
        baseRatePct: v.baseRatePct,
        minPerAssessor: v.minPerAssessor,
        newAssessorBoostPct: v.newAssessorBoostPct,
        maxRatePct: v.maxRatePct,
        stratifyBy: v.stratifyBy,
        reproducibleSeed: !!v.reproducibleSeed,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `The rules are sound. New assessors are sampled at ${o.effectiveNewAssessorRate}%.`,
        "The rules need changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      baseRatePct: 10,
      minPerAssessor: 2,
      newAssessorBoostPct: 20,
      maxRatePct: 50,
      stratifyBy: ["assessor"],
      reproducibleSeed: true,
    }),
  },
  {
    code: "POE-ADM-016",
    screen: "settings",
    group: "standards",
    title: "Evidence-quality checklist",
    personas: ["admin", "coordinator", "verifier"],
    purpose:
      "Checks a checklist used to judge evidence: that all four questions (authentic, valid, current, sufficient) are covered and weights are sensible.",
    fields: [
      F.text("id", "Checklist name"),
      F.num("version", "Version", { min: 1, max: 999, initial: 1 }),
      F.num("passMarkPct", "Pass mark (%)", { min: 1, max: 100, initial: 80 }),
      F.rows("items", "Questions", [
        F.pick("dimension", "Covers", [
          ["authenticity", "Is it the learner’s own work (authentic)?"],
          ["validity", "Does it show the right skill (valid)?"],
          ["currency", "Is it recent enough (current)?"],
          ["sufficiency", "Is there enough of it (sufficient)?"],
        ]),
        F.text("text", "Question to ask"),
        F.yes("mandatory", "Must be answered yes"),
        F.num("weight", "Weight", { min: 1, max: 100, initial: 1 }),
      ]),
    ],
    build: (v) => ({
      checklist: {
        id: v.id,
        version: v.version,
        passMarkPct: v.passMarkPct,
        items: v.items.map((i: any, k: number) => ({
          id: `Q${k + 1}`,
          dimension: i.dimension,
          text: i.text,
          mandatory: !!i.mandatory,
          weight: i.weight,
        })),
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The checklist is complete.",
        "The checklist needs changes.",
        [["Covers", o.dimensionsCovered.join(", ")]],
        list("To fix", o.problems),
      ),
    sample: () => ({
      id: "evidence-quality",
      version: 1,
      passMarkPct: 80,
      items: ["authenticity", "validity", "currency", "sufficiency"].map((d) => ({
        dimension: d,
        text: `Does the evidence meet the ${d} test?`,
        mandatory: true,
        weight: 1,
      })),
    }),
  },
  {
    code: "POE-ADM-019",
    screen: "settings",
    group: "rules",
    title: "Record a configuration change",
    personas: ["admin", "coordinator"],
    purpose:
      "Records who changed a setting, from what to what and why. A change to a sensitive setting needs the name of an approver.",
    fields: [
      F.text("key", "Setting changed"),
      F.text("before", "Value before"),
      F.text("after", "Value after"),
      F.text("reason", "Why"),
      F.yes("sensitive", "This is a sensitive setting"),
      F.text("approvedBy", "Approved by", { required: false }),
    ],
    build: (v) => ({
      key: v.key,
      before: v.before,
      after: v.after,
      reason: v.reason,
      sensitive: !!v.sensitive,
      approval: v.approvedBy ? { approvedBy: v.approvedBy } : undefined,
    }),
    summarise: (o: any) =>
      o.entry
        ? sum(`Change recorded at ${o.entry.at}.`, "success", [
            ["Setting", o.entry.key],
            ["Changed by", o.entry.by],
          ])
        : sum("Not recorded. A sensitive change needs an approver.", "warning"),
    sample: () => ({
      key: "reviewSlaDays",
      before: "14",
      after: "10",
      reason: "Faster turnaround agreed with the academic board",
      sensitive: false,
    }),
  },
  {
    code: "POE-ADM-023",
    screen: "settings",
    group: "rules",
    title: "Data-quality scan",
    personas: ["admin", "coordinator"],
    purpose:
      "Scans every stored portfolio and evidence item for gaps such as no units, an unknown curriculum version, or a file with no fingerprint, and lists the ones to fix.",
    fields: [
      F.lines("knownCurriculumVersions", "Curriculum versions that exist", {
        help: "Any portfolio on another version is reported.",
      }),
    ],
    build: (v, x) => ({
      knownCurriculumVersions: v.knownCurriculumVersions,
      portfolios: x.c.app.store
        .list<PortfolioDoc>(C.portfolio)
        .map((r) => r.doc)
        .map((p) => ({
          id: p.id,
          learnerId: p.learnerId,
          state: p.state as string,
          curriculumVersion: p.curriculumVersion,
          unitCount: p.unitIds?.length ?? 0,
          assessorId: p.assessorId,
        })),
      evidence: x.c.app.store
        .list<any>(C.evidence)
        .map((r) => r.doc)
        .map((e: any) => ({
          id: e.id,
          portfolioId: e.portfolioId,
          status: e.status as string,
          criterionCount: (e.criterionIds ?? []).length,
          hasHash: !!e.sha256,
          hasAlt: !!e.altText,
          isImage: String(e.mime ?? "").startsWith("image/"),
        })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.issues.length,
        "No data-quality problems found.",
        `${n(o.issues.length, "kind of problem")} found.`,
        o.issues.map(
          (i: any) => [i.kind.replace(/_/g, " "), n(i.ids.length, "record")] as [string, string],
        ),
      ),
    sample: () => ({ knownCurriculumVersions: ["1", "2"] }),
  },

  /* ------------------------------------------------------------------ security */
  {
    code: "POE-SEC-008",
    screen: "settings",
    group: "security",
    title: "Are permissions as small as they should be?",
    personas: ["admin", "coordinator"],
    purpose:
      "Compares the permissions each role has now with the minimum baseline, and lists extra permissions that may no longer be needed.",
    fields: [
      F.rows("baseline", "Baseline (the minimum each role needs)", [
        F.text("role", "Role"),
        F.text("permissions", "Permissions", { help: "Separate with commas." }),
      ]),
      F.rows("granted", "Permissions granted now", [
        F.text("role", "Role"),
        F.text("permissions", "Permissions", { help: "Separate with commas." }),
      ]),
    ],
    build: (v) => ({
      baseline: Object.fromEntries(v.baseline.map((r: any) => [r.role, csv(r.permissions)])),
      granted: Object.fromEntries(v.granted.map((r: any) => [r.role, csv(r.permissions)])),
    }),
    summarise: (o: any) => {
      const keys = Object.keys(o).filter((k) => Array.isArray(o[k]) && o[k].length);
      return yesNo(
        !keys.length,
        "Every role has no more than it needs.",
        "Some roles have extra permissions.",
        undefined,
        keys.map((k) => ({
          title: k.replace(/([A-Z])/g, " $1").toLowerCase(),
          items: (o[k] as any[]).map((x) => (typeof x === "string" ? x : JSON.stringify(x))),
        })),
      );
    },
    sample: () => ({
      baseline: [{ role: "trainer", permissions: "view, review" }],
      granted: [{ role: "trainer", permissions: "view, review" }],
    }),
  },
  {
    code: "POE-SEC-029",
    screen: "settings",
    group: "security",
    title: "Is evidence private by default?",
    personas: [...ADMIN_QA, "assessor", "trainer", "learner", "verifier"],
    purpose:
      "Checks a sharing choice: evidence stays private unless someone is named, and a public link is never allowed.",
    fields: [
      F.pick(
        "visibility",
        "Who can see it",
        [
          ["private", "Only the people who need it"],
          ["shared", "The people named below"],
        ],
        { required: false },
      ),
      F.lines("sharedWith", "Shared with", { required: false }),
      F.yes("publicLink", "Make it available through a public link"),
    ],
    build: (v) => ({
      visibility: v.visibility || undefined,
      sharedWith: v.sharedWith ?? [],
      publicLink: !!v.publicLink,
    }),
    summarise: (o: any) =>
      sum(
        o.visibility === "private"
          ? "Private."
          : `Shared with ${n(o.sharedWith.length, "person", "people")}.`,
        "success",
      ),
    sample: () => ({ visibility: "private" }),
  },
  {
    code: "POE-SEC-032",
    screen: "settings",
    group: "security",
    title: "Is consent in place?",
    personas: [...ADMIN_QA, "assessor", "trainer", "verifier"],
    purpose:
      "Checks that consent covers the purpose, is not withdrawn, matches the current policy version, and has a guardian’s consent if the person is a minor.",
    fields: [
      F.text("subjectId", "Who gave consent"),
      F.lines("purposes", "What they agreed to"),
      F.date("givenAt", "Given on"),
      F.date("withdrawnAt", "Withdrawn on", { required: false }),
      F.text("version", "Policy version they agreed to"),
      F.pick("method", "How it was given", [
        ["portal_checkbox", "Ticked a box in the portal"],
        ["signed_form", "Signed a form"],
        ["verbal_recorded", "Said so, and it was recorded"],
      ]),
      F.text("requiredPurpose", "Purpose you need consent for"),
      F.text("currentPolicyVersion", "Current policy version"),
      F.yes("subjectIsMinor", "They are under 18"),
      F.yes("guardianConsentRecorded", "A guardian’s consent is recorded"),
    ],
    build: (v, x) => ({
      asOf: x.today,
      requiredPurpose: v.requiredPurpose,
      currentPolicyVersion: v.currentPolicyVersion,
      subjectIsMinor: !!v.subjectIsMinor,
      guardianConsentRecorded: !!v.guardianConsentRecorded,
      consent: {
        subjectId: v.subjectId,
        purposes: v.purposes,
        givenAt: v.givenAt,
        withdrawnAt: v.withdrawnAt || undefined,
        version: v.version,
        capturedBy: x.actorId,
        method: v.method,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "Consent is valid.",
        "Consent is not valid for this purpose.",
        o.needsRenewal ? [["Renewal", "Consent should be asked for again"]] : undefined,
        list("Reasons", o.reasons),
      ),
    sample: (s) => ({
      subjectId: "learner-1",
      purposes: ["assessment"],
      givenAt: s.inDays(-60),
      version: "2",
      method: "portal_checkbox",
      requiredPurpose: "assessment",
      currentPolicyVersion: "2",
    }),
  },
  {
    code: "POE-SEC-034",
    screen: "settings",
    group: "security",
    title: "Unusual access alerts",
    personas: ["admin", "verifier"],
    purpose:
      "Looks through a window of activity for bulk downloads, repeated failures and one person opening many learners’ evidence.",
    fields: [
      F.num("windowMin", "Look at the last (minutes)", { min: 1, max: 10080, initial: 60 }),
      F.num("downloads", "Downloads that count as bulk", { min: 1, initial: 20 }),
      F.num("failures", "Failures in a row that matter", { min: 1, initial: 5 }),
      F.num("distinctLearners", "Different learners opened that matter", { min: 1, initial: 10 }),
      F.rows("events", "Activity", [
        F.staff({ id: "actor", label: "Who" }),
        F.pick("action", "What", [
          ["download", "Downloaded evidence"],
          ["view", "Viewed evidence"],
          ["login", "Signed in"],
        ]),
        F.when("at", "When"),
        F.yes("success", "It worked"),
        F.learner({ required: false }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.now.toISOString(),
      windowMin: v.windowMin,
      thresholds: {
        downloads: v.downloads,
        failures: v.failures,
        distinctLearners: v.distinctLearners,
      },
      events: v.events.map((e: any) => ({
        actor: e.actor,
        action: e.action,
        at: e.at.length === 16 ? `${e.at}:00.000Z` : e.at,
        success: !!e.success,
        learnerId: e.learnerId || undefined,
      })),
    }),
    summarise: (o: any, _v, x) =>
      yesNo(
        !o.alerts.length,
        "Nothing unusual.",
        `${n(o.alerts.length, "alert")} raised.`,
        o.alerts.map(
          (a: any) =>
            [x.nameOf(a.actor), `${String(a.kind).replace(/_/g, " ")} (${a.count})`] as [
              string,
              string,
            ],
        ),
      ),
    sample: (s) => ({
      windowMin: 10080,
      downloads: 5,
      failures: 3,
      distinctLearners: 4,
      events: [
        {
          actor: s.trainer,
          action: "view",
          at: new Date().toISOString().slice(0, 16),
          success: true,
          learnerId: s.learner,
        },
      ],
    }),
  },
  {
    code: "POE-SEC-035",
    screen: "settings",
    group: "security",
    title: "Test for access that should not exist",
    personas: ["admin", "verifier"],
    purpose:
      "Compares what each role could actually do in a test with what they should be able to do, and lists any escalation or missing permission.",
    fields: [
      F.rows("baseline", "What each role should be able to do", [
        F.text("role", "Role"),
        F.text("action", "Action"),
      ]),
      F.rows("observed", "What happened in the test", [
        F.text("role", "Role"),
        F.text("action", "Action"),
        F.yes("allowed", "It was allowed"),
      ]),
    ],
    build: (v) => ({
      baseline: v.baseline.map((b: any) => ({ role: b.role, action: b.action })),
      observed: v.observed.map((o: any) => ({
        role: o.role,
        action: o.action,
        allowed: !!o.allowed,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.escalations.length && !o.missingAllowed.length,
        "Access matches what was intended.",
        "Access does not match what was intended.",
        undefined,
        [
          ...(list(
            "Could do more than intended",
            o.escalations.map((e: any) => `${e.role}: ${e.action}`),
          ) ?? []),
          ...(list(
            "Could not do what they should",
            o.missingAllowed.map((e: any) => `${e.role}: ${e.action}`),
          ) ?? []),
        ],
      ),
    sample: () => ({
      baseline: [{ role: "learner", action: "view own portfolio" }],
      observed: [
        { role: "learner", action: "view own portfolio", allowed: true },
        { role: "learner", action: "view another portfolio", allowed: false },
      ],
    }),
  },
];

void (null as unknown as X);
