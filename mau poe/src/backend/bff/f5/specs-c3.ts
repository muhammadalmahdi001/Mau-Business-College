import { C2 } from "../../runtime/collections";
import * as F from "./fields";
import { sum, yesNo, type Feature } from "./kit";

/* Accessibility and accommodations, notification preferences, data protection and package exports. */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;

const folio = (x: any, portfolioId: string) =>
  x
    .evidenceOf(portfolioId)
    .filter((e: any) => !["draft", "withdrawn"].includes(e.status))
    .map((e: any, i: number) => ({
      evidenceId: e.id,
      folioRef: `E${String(i + 1).padStart(3, "0")}`,
      title: e.title as string,
    }));

export const SPECS_C3: Feature[] = [
  {
    code: "POE-ACC-011",
    screen: "records",
    group: "access",
    title: "Approved accommodations",
    personas: [...ALL],
    purpose:
      "Add, revoke or look up the adjustments a learner is entitled to. Access is restricted to people who need to know.",
    fields: [
      F.pick("op", "What to do", [
        ["list", "Show a learner’s accommodations"],
        ["effective", "What applies on a date"],
        ["add", "Add one"],
        ["revoke", "Revoke one"],
      ]),
      F.learner({ required: false }),
      F.pick(
        "kind",
        "Kind",
        [
          "extra_time",
          "reader",
          "scribe",
          "rest_breaks",
          "separate_room",
          "assistive_tech",
          "format",
          "other",
        ],
        { required: false },
      ),
      F.text("summary", "Summary", { required: false }),
      F.num("extraTimeFactor", "Extra time (for example 1.25)", {
        required: false,
        min: 1,
        max: 3,
      }),
      F.date("validFrom", "Valid from", { required: false }),
      F.date("validTo", "Valid until", { required: false }),
      F.text("id", "Accommodation id", { required: false }),
      F.text("reason", "Reason to revoke", { required: false }),
      F.date("on", "On date", { required: false }),
    ],
    build: (v, x) => {
      const learnerId = v.learnerId ?? x.actorId;
      if (v.op === "add")
        return {
          op: "add",
          learnerId,
          kind: v.kind,
          summary: v.summary,
          extraTimeFactor: v.extraTimeFactor,
          validFrom: v.validFrom,
          validTo: v.validTo,
        };
      if (v.op === "revoke") return { op: "revoke", id: v.id, reason: v.reason };
      if (v.op === "effective") return { op: "effective", learnerId, on: v.on };
      return { op: "list", learnerId };
    },
    sample: (s) => ({ op: "list", learnerId: s.learner }),
  },
  {
    code: "POE-ACC-012",
    screen: "records",
    group: "access",
    title: "Alternative evidence formats",
    personas: ["assessor", "coordinator", "learner"],
    purpose:
      "Where authorised, evidence can be given in another form (spoken instead of written). Criteria needing direct observation cannot be swapped.",
    fields: [
      F.text("evidenceKind", "Usual kind"),
      F.text("alternativeKind", "Alternative kind"),
      F.criterion({ id: "criterionIds", label: "Criteria", multi: true }),
      F.area("reason", "Reason", { min: 10 }),
      F.text("approvedBy", "Approved by", { required: false }),
      F.text("accommodationRef", "Accommodation reference", { required: false }),
      F.lines("direct", "Criteria that need direct observation", { required: false }),
      F.lines("allowed", "Allowed swaps (kind: alternative, alternative)"),
    ],
    build: (v) => ({
      request: {
        evidenceKind: v.evidenceKind,
        alternativeKind: v.alternativeKind,
        criterionIds: v.criterionIds,
        reason: v.reason,
      },
      approval: v.approvedBy
        ? { approvedBy: v.approvedBy, accommodationRef: v.accommodationRef ?? "" }
        : undefined,
      allowedAlternatives: Object.fromEntries(
        (v.allowed as string[]).map((l) => {
          const [k, rest] = l.split(":");
          return [
            k.trim(),
            (rest ?? "")
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
          ];
        }),
      ),
      criteriaRequiringDirectObservation: v.direct ?? [],
    }),
    sample: (s) => ({
      evidenceKind: "written",
      alternativeKind: "oral",
      criterionIds: s.criteria.slice(0, 1),
      reason: "Reading difficulty documented",
      approvedBy: "C1",
      accommodationRef: "ACC-1",
      allowed: ["written: oral, video"],
    }),
  },
  {
    code: "POE-ACC-014",
    screen: "records",
    group: "access",
    title: "Translation of evidence text",
    personas: [...ALL],
    purpose:
      "Ask for a translation, have a translator claim and submit it, and have it approved before it is used.",
    fields: [
      F.pick("op", "What to do", [
        ["list", "List requests"],
        ["request", "Ask for a translation"],
      ]),
      F.portfolio({ required: false }),
      F.text("fieldRef", "Which text", { required: false, initial: "description" }),
      F.text("sourceLang", "Translate from", { required: false, initial: "sw" }),
      F.text("targetLang", "Translate into", { required: false, initial: "en" }),
      F.area("sourceText", "Text to translate", { required: false }),
    ],
    build: (v) =>
      v.op === "request"
        ? {
            op: "request",
            portfolioId: v.portfolioId,
            fieldRef: v.fieldRef,
            sourceLang: v.sourceLang,
            targetLang: v.targetLang,
            sourceText: v.sourceText,
          }
        : { op: "list" },
    sample: () => ({ op: "list" }),
  },
  {
    code: "POE-NOT-015",
    screen: "records",
    group: "notify",
    title: "My notification preferences",
    personas: [...ALL],
    purpose:
      "Choose how you hear about each event. Decisions, deadlines and security alerts are always sent, and quiet hours delay the rest.",
    fields: [
      F.pick("event", "Event", [
        "feedback_received",
        "evidence_returned",
        "review_assigned",
        "deadline_soon",
        "decision_recorded",
        "deadline_overdue",
        "security_alert",
      ]),
      F.pick("channel", "Channel to test", ["email", "in_app", "sms"]),
      F.yes("email", "Send by email"),
      F.yes("inApp", "Show in the app"),
      F.yes("sms", "Send by SMS"),
      F.num("quietFrom", "Quiet from (hour)", { required: false, min: 0, max: 23 }),
      F.num("quietTo", "Quiet until (hour)", { required: false, min: 0, max: 23 }),
      F.num("hourLocal", "Hour now (0–23)", { min: 0, max: 23, initial: 10 }),
    ],
    build: (v, x) => {
      const prev = x.rec("notif-prefs", x.actorId)?.doc.preferences ?? {};
      return {
        event: v.event,
        channel: v.channel,
        preferences: { ...prev, [v.event]: { email: !!v.email, in_app: !!v.inApp, sms: !!v.sms } },
        defaults: { email: true, in_app: true, sms: false },
        quietHours:
          v.quietFrom !== undefined && v.quietTo !== undefined
            ? { from: v.quietFrom, to: v.quietTo }
            : undefined,
        hourLocal: v.hourLocal,
      };
    },
    save: (_o, v, x) => {
      const prev = x.rec("notif-prefs", x.actorId)?.doc.preferences ?? {};
      x.putRec("notif-prefs", x.actorId, {
        preferences: { ...prev, [v.event]: { email: !!v.email, in_app: !!v.inApp, sms: !!v.sms } },
      });
    },
    summarise: (o) =>
      sum(o.send ? "This will be sent now." : "This will not be sent now.", "neutral", [
        ["Why", o.reason],
      ]),
    sample: () => ({
      event: "feedback_received",
      channel: "email",
      email: true,
      inApp: true,
      hourLocal: 10,
    }),
  },
  {
    code: "POE-SEC-024",
    screen: "records",
    group: "data",
    title: "Retention period",
    personas: ["admin"],
    purpose:
      "How long a closed record must be kept, whether it can be disposed of, and what a legal hold changes.",
    fields: [
      F.portfolio(),
      F.date("closedAt", "Closed on"),
      F.num("retentionYears", "Keep for (years)", { min: 1, max: 100, initial: 7 }),
      F.yes("hold", "There is a legal hold"),
      F.text("holdReason", "Hold reason", { required: false }),
      F.text("disposalApprovedBy", "Disposal approved by", { required: false }),
    ],
    build: (v, x) => ({
      record: {
        id: v.portfolioId,
        closedAt: v.closedAt,
        retentionYears: v.retentionYears,
        legalHold: v.hold
          ? { id: "H1", placedBy: x.actorId, reason: v.holdReason ?? "hold" }
          : null,
        disposalApprovedBy: v.disposalApprovedBy,
      },
      asOf: x.today,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, closedAt: s.inDays(-400), retentionYears: 7 }),
  },
  {
    code: "POE-SEC-025",
    screen: "records",
    group: "data",
    title: "Legal hold and lawful deletion",
    personas: ["admin"],
    purpose:
      "Place or release a hold, list holds, or check whether a portfolio may be deleted. A hold always blocks deletion.",
    fields: [
      F.pick("op", "What to do", [
        ["list", "List holds"],
        ["may_delete", "May this be deleted?"],
        ["place", "Place a hold"],
        ["release", "Release a hold"],
      ]),
      F.portfolio({ required: false }),
      F.pick("scope", "Scope", ["portfolio", "learner"], { required: false }),
      F.text("reason", "Reason", { required: false }),
      F.text("authority", "Authority", { required: false }),
      F.text("holdId", "Hold id", { required: false }),
    ],
    build: (v) => {
      if (v.op === "place")
        return {
          op: "place",
          scope: v.scope ?? "portfolio",
          targetId: v.portfolioId,
          reason: v.reason,
          authority: v.authority,
        };
      if (v.op === "release") return { op: "release", holdId: v.holdId, reason: v.reason };
      if (v.op === "may_delete") return { op: "may_delete", portfolioId: v.portfolioId };
      return { op: "list", activeOnly: true };
    },
    sample: () => ({ op: "list" }),
  },
  {
    code: "POE-SEC-026",
    screen: "records",
    group: "data",
    title: "Personal-data requests",
    personas: ["admin"],
    purpose:
      "Deadline and handling for a request to see, correct or delete personal data, noting what must be kept.",
    fields: [
      F.text("id", "Request id"),
      F.pick("type", "Type", ["access", "correction", "deletion"]),
      F.date("receivedOn", "Received on"),
      F.yes("subjectVerified", "The person’s identity is verified"),
      F.pick("status", "Status", ["received", "in_progress", "completed", "refused"]),
      F.yes("legalHold", "There is a legal hold"),
      F.yes("recordsRetained", "Assessment records must be retained"),
      F.num("responseDays", "Days to respond", { min: 1, max: 90, initial: 30 }),
    ],
    build: (v, x) => ({
      request: {
        id: v.id,
        type: v.type,
        receivedOn: v.receivedOn,
        subjectVerified: !!v.subjectVerified,
        status: v.status,
      },
      legalHold: !!v.legalHold,
      assessmentRecordsRetained: !!v.recordsRetained,
      responseDays: v.responseDays,
      asOf: x.today,
    }),
    save: (o, v, x) => {
      x.putRec("dsr", v.id, { id: v.id, type: v.type, dueOn: o.dueOn, status: v.status });
    },
    sample: (s) => ({
      id: "DSR-1",
      type: "access",
      receivedOn: s.inDays(-5),
      subjectVerified: true,
      status: "received",
      responseDays: 30,
    }),
  },
  {
    code: "POE-SEC-027",
    screen: "records",
    group: "data",
    title: "Privacy incident assessment",
    personas: ["admin"],
    purpose:
      "Scores a privacy incident by what data was involved and how many people, and says whether the data protection officer must be told.",
    fields: [
      F.many("dataCategories", "Data involved", [
        "identity",
        "assessment_results",
        "evidence_files",
        "employer_confidential",
        "accommodation_details",
        "credentials",
      ]),
      F.num("affectedPeople", "People affected", { min: 0, max: 1000000 }),
      F.yes("externalDisclosure", "Data went outside the institution"),
      F.yes("containmentConfirmed", "The incident is contained"),
      F.yes("involvesMinors", "Minors are involved"),
    ],
    build: (v) => ({
      incident: {
        dataCategories: v.dataCategories,
        affectedPeople: v.affectedPeople,
        externalDisclosure: !!v.externalDisclosure,
        containmentConfirmed: !!v.containmentConfirmed,
        involvesMinors: !!v.involvesMinors,
      },
    }),
    save: (o, v, x) => {
      x.putRec("privacy-incident", `${x.now.getTime()}`, {
        severity: o.severity,
        categories: v.dataCategories,
        affected: v.affectedPeople,
      });
    },
    summarise: (o) =>
      sum(
        `Severity: ${o.severity}.`,
        o.severity === "low" ? "success" : "warning",
        [
          ["Score", String(o.score)],
          ["Tell the data protection officer", o.notifyLegalOrDpo ? "Yes" : "No"],
        ],
        [{ title: "Actions", items: o.actions }],
      ),
    sample: () => ({ dataCategories: ["identity"], affectedPeople: 3, containmentConfirmed: true }),
  },
  {
    code: "POE-STO-008",
    screen: "records",
    group: "exports",
    title: "Download a portfolio package",
    personas: ["learner", "coordinator", "admin"],
    purpose:
      "Chooses what goes in the package and checks the file layout is safe. Confirm to start building it.",
    fields: [
      F.portfolio(),
      F.yes("manifest", "Include a manifest"),
      F.yes("mappings", "Include competency mappings"),
      F.yes("decisions", "Include decisions"),
      F.yes("verification", "Include verification records"),
      F.yes("start", "Start building the package now"),
    ],
    build: (v, x) => ({
      portfolioRef: v.portfolioId.length < 3 ? `PF-${v.portfolioId}` : v.portfolioId,
      evidence: folio(x, v.portfolioId).map((e: any) => ({
        evidenceId: e.evidenceId,
        unitCode: x.units()[0]?.code ?? "U",
        fileName: `${e.title.replace(/[^\w.-]+/g, "_")}.dat`,
        folioRef: e.folioRef,
      })),
      include: {
        manifest: !!v.manifest,
        mappings: !!v.mappings,
        decisions: !!v.decisions,
        verification: !!v.verification,
      },
    }),
    save: async (_o, v, x) => {
      if (v.start)
        await x.c.app.rt.call(
          "POE-OPS-001",
          { op: "request", portfolioId: v.portfolioId, template: "default" },
          x.c.actor,
        );
    },
    summarise: (o, v) =>
      sum(
        `${o.files.length} file(s) planned${v.start ? "; the package is being built" : ""}.`,
        o.collisions.length ? "warning" : "success",
        undefined,
        o.collisions.length ? [{ title: "Name clashes", items: o.collisions }] : [],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      manifest: true,
      mappings: true,
      decisions: true,
      verification: false,
      start: false,
    }),
  },
  {
    code: "POE-STO-009",
    screen: "records",
    group: "exports",
    title: "Check a package against its manifest",
    personas: ["learner", "coordinator", "admin", "verifier"],
    purpose:
      "Every file present with the stated size and SHA-256, nothing extra, and a valid signature.",
    fields: [
      F.pick("blobKey", "Package", [], {
        options: { lookup: "export" },
        help: "Finished exports of portfolios you can see",
      }),
    ],
    build: (v) => ({ blobKey: v.blobKey }),
    sample: () => ({ blobKey: "f".repeat(64) }),
    expect: "refuse",
  },
  {
    code: "POE-STO-010",
    screen: "records",
    group: "exports",
    title: "Export competency mappings",
    personas: ["assessor", "verifier", "coordinator", "admin"],
    purpose:
      "A table of which evidence supports which criterion. Cells that could run as spreadsheet formulas are made safe.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const ks = x.criteria();
      const unitCode = (id: string) => x.units().find((u) => u.id === id)?.code ?? id;
      const refs = new Map(folio(x, v.portfolioId).map((e: any) => [e.evidenceId, e]));
      return {
        mappings: x.c.app.store
          .list<any>(C2.mapping, (m) => m.portfolioId === v.portfolioId)
          .map((r) => {
            const k = ks.find((y) => y.id === r.doc.criterionId);
            const ref: any = refs.get(r.doc.evidenceId);
            return {
              criterionCode: k?.code ?? r.doc.criterionId,
              unitCode: unitCode(k?.unitId ?? ""),
              evidenceFolioRef: ref?.folioRef ?? r.doc.evidenceId,
              evidenceTitle: ref?.title ?? "",
              mappedBy: r.doc.mappedBy,
              mappedAt: r.doc.mappedAt,
              rationale: r.doc.rationale,
            };
          }),
        criteria: ks.map((k) => ({
          code: k.code ?? k.id,
          unitCode: unitCode(k.unitId),
          required: k.mandatory !== false,
        })),
      };
    },
    summarise: (o) =>
      sum(
        `${o.rowCount} mapping(s) exported, ${o.criteriaCovered} criteria covered.`,
        o.unmappedRequired.length ? "warning" : "success",
        undefined,
        [
          { title: "Preview", items: String(o.csv).split("\n").slice(0, 6) },
          ...(o.unmappedRequired.length
            ? [{ title: "Required criteria without evidence", items: o.unmappedRequired }]
            : []),
        ],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-STO-011",
    screen: "records",
    group: "exports",
    title: "Assessment and verification records for an export",
    personas: ["learner", "verifier", "coordinator", "admin"],
    purpose:
      "Decisions, reviews, samples and actions for one portfolio, with names and internal comments removed as you choose.",
    fields: [
      F.portfolio(),
      F.many(
        "redact",
        "Remove",
        [
          ["assessor_names", "Assessor names"],
          ["internal_comments", "Internal comments"],
          ["learner_contact", "Learner contact details"],
        ],
        { required: false },
      ),
    ],
    build: (v) => ({ portfolioId: v.portfolioId, redact: v.redact }),
    sample: (s) => ({ portfolioId: s.portfolio, redact: ["internal_comments"] }),
  },
  {
    code: "POE-STO-012",
    screen: "records",
    group: "exports",
    title: "Check file integrity",
    personas: ["learner", "assessor", "verifier", "coordinator", "admin"],
    purpose:
      "Reads each stored file again and compares it with the fingerprint taken at upload. Nothing is changed.",
    fields: [F.portfolio()],
    build: (v) => ({ portfolioId: v.portfolioId }),
    summarise: (o) =>
      yesNo(
        !o.problems.length,
        `All ${o.checked} file(s) are intact.`,
        `${o.problems.length} file(s) have a problem.`,
        [
          ["Checked", String(o.checked)],
          ["Fine", String(o.ok)],
        ],
        o.problems.length
          ? [
              {
                title: "Problems",
                items: o.problems.map(
                  (p: any) => `${p.evidenceId}: ${String(p.problem).replace(/_/g, " ")}`,
                ),
              },
            ]
          : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
];
