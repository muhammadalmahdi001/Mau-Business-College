import * as F from "./fields";
import { sum, yesNo, type Feature } from "./kit";

/* Batch F11 (ninth part): accessibility, storage and backup, and operations. Administrators fill in labelled tables
 * (volumes, backup jobs, services, load-test runs) and get a plain verdict with what to do next. */

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const csv = (t: unknown): string[] =>
  String(t ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const ADMINS = ["admin"] as const;
const ADMIN_PLUS = ["admin", "coordinator", "verifier"] as const;
const STAFF = ["admin", "coordinator", "verifier", "assessor", "trainer"] as const;
const iso = (t: string) => (t.length === 16 ? `${t}:00.000Z` : t);

export const SPECS_E9: Feature[] = [
  /* ------------------------------------------------------------------ accessibility */
  {
    code: "POE-ACC-003",
    screen: "operations",
    group: "access",
    title: "Are error messages accessible?",
    personas: [...STAFF],
    purpose:
      "Checks that a form’s error messages say what is wrong in words, are not shown by colour alone, and are announced to screen-reader users.",
    fields: [
      F.rows("errors", "Error messages on the form", [
        F.text("fieldLabel", "Field"),
        F.text("message", "Message shown"),
        F.yes("text", "Shown as words"),
        F.yes("icon", "Has an icon"),
        F.yes("colourOnly", "Shown by colour only"),
        F.pick("programmaticLink", "Linked to the field for screen readers", [
          ["aria-describedby", "Yes (described by)"],
          ["aria-errormessage", "Yes (error message)"],
          ["none", "No"],
        ]),
        F.pick("liveRegion", "Announced when it appears", [
          ["assertive", "Immediately"],
          ["polite", "When the reader is free"],
          ["none", "Not announced"],
        ]),
      ]),
      F.yes("focusMovedToFirst", "Focus moves to the first error when the form is rejected"),
    ],
    build: (v) => ({
      errors: v.errors.map((e: any, i: number) => ({
        fieldId: `FIELD-${i + 1}`,
        fieldLabel: e.fieldLabel,
        message: e.message,
        displayedAs: { text: !!e.text, icon: !!e.icon, colourOnly: !!e.colourOnly },
        programmaticLink: e.programmaticLink,
        liveRegion: e.liveRegion,
        focusMovedToFirst: i === 0 ? !!v.focusMovedToFirst : undefined,
      })),
    }),
    summarise: (o: any, v) =>
      yesNo(
        o.passed,
        "The error messages are accessible.",
        "Some error messages are not accessible.",
        undefined,
        o.results
          .filter((r: any) => r.problems.length)
          .map((r: any) => ({
            title:
              v.errors?.[Number(String(r.fieldId).replace("FIELD-", "")) - 1]?.fieldLabel ??
              r.fieldId,
            items: [...r.problems, ...(r.suggestion ? [`Suggestion: ${r.suggestion}`] : [])],
          })),
      ),
    sample: () => ({
      errors: [
        {
          fieldLabel: "Email",
          message: "Enter an email address such as name@example.com",
          text: true,
          icon: true,
          programmaticLink: "aria-describedby",
          liveRegion: "polite",
        },
      ],
      focusMovedToFirst: true,
    }),
  },
  {
    code: "POE-ACC-010",
    screen: "operations",
    group: "access",
    title: "Accommodations for evidence submission",
    personas: [...ADMINS, "coordinator"],
    purpose:
      "Checks the list of accommodations learners may be given, such as extra time or a scribe, and which ones need approval or change the standard.",
    fields: [
      F.rows("options", "Accommodations", [
        F.text("label", "Name shown"),
        F.pick("kind", "Kind", [
          ["extra_time", "Extra time"],
          ["alternative_format", "Another format"],
          ["assistive_technology", "Assistive technology"],
          ["scribe", "A scribe"],
          ["rest_breaks", "Rest breaks"],
          ["language_support", "Language support"],
        ]),
        F.yes("requiresApproval", "Needs approval"),
        F.yes("alteresStandard", "Changes what is being assessed"),
        F.num("defaultExtraTimePct", "Usual extra time (%)", { required: false, min: 0, max: 200 }),
        F.num("maxExtraTimePct", "Most extra time (%)", { required: false, min: 0, max: 200 }),
      ]),
    ],
    build: (v) => ({
      options: v.options.map((o: any, i: number) => ({
        key: `ACC-${i + 1}`,
        label: o.label,
        kind: o.kind,
        requiresApproval: !!o.requiresApproval,
        alteresStandard: !!o.alteresStandard,
        defaultExtraTimePct: o.defaultExtraTimePct,
        maxExtraTimePct: o.maxExtraTimePct,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The accommodations list is sound.",
        "The list needs changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      options: [
        {
          label: "Extra writing time",
          kind: "extra_time",
          requiresApproval: true,
          alteresStandard: false,
          defaultExtraTimePct: 25,
          maxExtraTimePct: 50,
        },
      ],
    }),
  },
  {
    code: "POE-ACC-013",
    screen: "operations",
    group: "access",
    title: "Adjusted assessment still equivalent?",
    personas: ["assessor", "verifier", "admin"],
    purpose:
      "Compares an adjusted assessment with the standard one and lists any criterion, condition or critical aspect that was dropped.",
    fields: [
      F.lines("standardCriteria", "Criteria in the standard assessment"),
      F.lines("standardConditions", "Conditions in the standard assessment", { required: false }),
      F.lines("standardCritical", "Critical aspects in the standard assessment", {
        required: false,
      }),
      F.lines("adjustedCriteria", "Criteria in the adjusted assessment"),
      F.lines("adjustedConditions", "Conditions in the adjusted assessment", { required: false }),
      F.lines("adjustedCritical", "Critical aspects in the adjusted assessment", {
        required: false,
      }),
      F.rows(
        "changes",
        "What was changed",
        [F.text("field", "Part changed"), F.text("description", "How it was changed")],
        { required: false },
      ),
    ],
    build: (v) => ({
      standard: {
        criterionIds: v.standardCriteria,
        conditions: v.standardConditions ?? [],
        criticalAspects: v.standardCritical ?? [],
      },
      adjusted: {
        criterionIds: v.adjustedCriteria,
        conditions: v.adjustedConditions ?? [],
        criticalAspects: v.adjustedCritical ?? [],
        changes: (v.changes ?? []).map((c: any) => ({
          field: c.field,
          description: c.description,
        })),
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.equivalent,
        "The adjusted assessment is equivalent.",
        "Something was dropped, so it is not equivalent.",
        undefined,
        [
          ...(list("Criteria dropped", o.dropped?.criteria) ?? []),
          ...(list("Conditions dropped", o.dropped?.conditions) ?? []),
          ...(list("Critical aspects dropped", o.dropped?.criticalAspects) ?? []),
        ],
      ),
    sample: () => ({
      standardCriteria: ["PC1", "PC2"],
      adjustedCriteria: ["PC1", "PC2"],
      changes: [{ field: "Format", description: "Answers given orally" }],
    }),
  },

  /* ------------------------------------------------------------------ storage and backup */
  {
    code: "POE-STO-007",
    screen: "operations",
    group: "storage",
    title: "May this file be compressed?",
    personas: ["admin", "verifier"],
    purpose:
      "Decides whether a smaller copy of a file may be made. The original is never changed; the copy is kept alongside it.",
    fields: [
      F.pick("mime", "File type", [
        ["video/mp4", "MP4 video"],
        ["image/jpeg", "JPEG photo"],
        ["application/pdf", "PDF"],
        ["application/zip", "ZIP bundle"],
      ]),
      F.num("sizeBytes", "File size (bytes)", { min: 1 }),
      F.yes("isEvidenceOfRecord", "This file is the evidence of record"),
      F.pick("derivativeKind", "What kind of smaller copy", [
        ["video_transcode", "Re-encoded video"],
        ["image_resize", "Smaller picture"],
        ["pdf_optimise", "Smaller PDF"],
        ["zip", "Zipped"],
      ]),
      F.num("minBytes", "Only files larger than (bytes)", { min: 0, initial: 5000000 }),
      F.many("allowedKinds", "Kinds of copy the policy allows", [
        ["video_transcode", "Re-encoded video"],
        ["image_resize", "Smaller picture"],
        ["pdf_optimise", "Smaller PDF"],
        ["zip", "Zipped"],
      ]),
    ],
    build: (v) => ({
      file: { mime: v.mime, sizeBytes: v.sizeBytes, isEvidenceOfRecord: !!v.isEvidenceOfRecord },
      policy: { minBytes: v.minBytes, allowedKinds: v.allowedKinds },
      derivativeKind: v.derivativeKind,
    }),
    summarise: (o: any) =>
      yesNo(o.allowed, "A smaller copy may be made. The original stays as it is.", "Not allowed.", [
        ["Why", o.reason],
      ]),
    sample: () => ({
      mime: "video/mp4",
      sizeBytes: 80000000,
      derivativeKind: "video_transcode",
      minBytes: 5000000,
      allowedKinds: ["video_transcode"],
    }),
  },
  {
    code: "POE-STO-013",
    screen: "operations",
    group: "storage",
    title: "Redaction when exporting",
    personas: ["admin", "coordinator"],
    purpose:
      "Applies a redaction profile to a record before it is exported, removing or masking fields and dropping files, and shows exactly what was applied.",
    fields: [
      F.text("profileId", "Profile name"),
      F.lines("removeFields", "Fields to remove"),
      F.lines("maskFields", "Fields to hide part of", { required: false }),
      F.lines("dropFiles", "Kinds of file to leave out", { required: false }),
      F.rows("record", "The record", [F.text("field", "Field"), F.text("value", "Value")]),
      F.rows(
        "files",
        "Files in the export",
        [F.text("path", "File"), F.text("kind", "Kind of file")],
        { required: false },
      ),
    ],
    build: (v) => ({
      profile: {
        id: v.profileId,
        removeFields: v.removeFields,
        maskFields: v.maskFields ?? [],
        dropFiles: v.dropFiles ?? [],
      },
      record: Object.fromEntries(v.record.map((r: any) => [r.field, r.value])),
      files: (v.files ?? []).map((f: any) => ({ path: f.path, kind: f.kind })),
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.applied.removed.length, "field")} removed, ${n(o.applied.masked.length, "field")} masked, ${n(o.applied.droppedFiles, "file")} left out.`,
        "success",
        Object.entries(o.record).map(([k, val]) => [k, String(val)] as [string, string]),
      ),
    sample: () => ({
      profileId: "external-verifier",
      removeFields: ["nationalId"],
      maskFields: ["phone"],
      record: [
        { field: "name", value: "Amina Otieno" },
        { field: "nationalId", value: "12345678" },
        { field: "phone", value: "0700123456" },
      ],
    }),
  },
  {
    code: "POE-STO-014",
    screen: "operations",
    group: "storage",
    title: "Long-term archive formats",
    personas: ["admin", "verifier"],
    purpose:
      "For each file, suggests an archive-friendly format for long-term keeping while the original is always kept as it is.",
    fields: [
      F.rows("files", "Files", [
        F.text("name", "File"),
        F.pick("mime", "File type", [
          ["application/pdf", "PDF"],
          ["image/jpeg", "JPEG photo"],
          ["image/png", "PNG picture"],
          ["video/mp4", "MP4 video"],
          ["audio/mpeg", "MP3 audio"],
          ["application/msword", "Word document (old)"],
          ["application/vnd.ms-excel", "Excel sheet (old)"],
        ]),
        F.yes("proprietary", "Needs a specific program to open"),
      ]),
    ],
    build: (v) => ({
      files: v.files.map((f: any, i: number) => ({
        id: f.name || `FILE-${i + 1}`,
        mime: f.mime,
        proprietary: !!f.proprietary,
      })),
    }),
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "file")} reviewed. Originals are always kept.`,
        "neutral",
        o.map(
          (r) =>
            [r.id, r.archivalFormat ? `${r.archivalFormat}. ${r.note}` : r.note] as [
              string,
              string,
            ],
        ),
      ),
    sample: () => ({
      files: [{ name: "job-card.doc", mime: "application/msword", proprietary: true }],
    }),
  },
  {
    code: "POE-STO-018",
    screen: "operations",
    group: "storage",
    title: "Is evidence storage backed up?",
    personas: ["admin", "verifier"],
    purpose:
      "Checks every storage volume has a backup job that meets your policy for frequency, retention, offsite copy and encryption, and projects backup growth.",
    fields: [
      F.num("rpoHours", "Most data you can afford to lose (hours)", {
        min: 1,
        max: 720,
        initial: 24,
      }),
      F.num("minRetentionDays", "Keep backups at least (days)", { min: 1, max: 3650, initial: 30 }),
      F.num("restoreTestWithinDays", "Test a restore at least every (days)", {
        min: 1,
        max: 730,
        initial: 90,
      }),
      F.yes("requireOffsite", "A copy must be kept offsite", { initial: true }),
      F.yes("requireEncrypted", "Backups must be encrypted", { initial: true }),
      F.rows("volumes", "Storage volumes", [
        F.text("name", "Volume"),
        F.pick("kind", "Kind", [
          ["database", "Database"],
          ["object_store", "File store"],
          ["file_share", "File share"],
        ]),
        F.yes("holdsEvidence", "Holds learner evidence"),
        F.num("sizeGb", "Size (GB)", { min: 0 }),
        F.num("growthGbPerMonth", "Grows by (GB a month)", { min: 0 }),
      ]),
      F.rows("jobs", "Backup jobs", [
        F.text("volume", "Volume it backs up"),
        F.num("frequencyHours", "Runs every (hours)", { min: 1 }),
        F.num("retentionDays", "Kept for (days)", { min: 1 }),
        F.when("lastSuccessAt", "Last worked at", { required: false }),
        F.yes("encrypted", "Encrypted"),
        F.yes("offsite", "Copied offsite"),
        F.date("restoreTestedOn", "Restore last tested on", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.now.toISOString(),
      policy: {
        rpoHours: v.rpoHours,
        minRetentionDays: v.minRetentionDays,
        requireOffsite: !!v.requireOffsite,
        requireEncrypted: !!v.requireEncrypted,
        restoreTestWithinDays: v.restoreTestWithinDays,
      },
      volumes: v.volumes.map((r: any) => ({
        id: r.name,
        kind: r.kind,
        holdsEvidence: !!r.holdsEvidence,
        sizeGb: r.sizeGb,
        growthGbPerMonth: r.growthGbPerMonth,
      })),
      jobs: v.jobs.map((j: any) => ({
        volumeId: j.volume,
        frequencyHours: j.frequencyHours,
        retentionDays: j.retentionDays,
        lastSuccessAt: j.lastSuccessAt ? iso(j.lastSuccessAt) : undefined,
        encrypted: !!j.encrypted,
        offsite: !!j.offsite,
        restoreTestedOn: j.restoreTestedOn || undefined,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.compliant,
        "Backups meet the policy.",
        "Backups do not meet the policy.",
        [["Backup space needed in 12 months", `${o.projectedBackupGbIn12Months} GB`]],
        [
          ...(list("Volumes holding evidence with no backup", o.evidenceVolumesUncovered) ?? []),
          ...(list(
            "Gaps",
            o.gaps.map((g: any) => `${g.volumeId}: ${g.gap}`),
          ) ?? []),
        ],
      ),
    sample: (s) => ({
      rpoHours: 24,
      minRetentionDays: 30,
      restoreTestWithinDays: 90,
      requireOffsite: true,
      requireEncrypted: true,
      volumes: [
        {
          name: "evidence-store",
          kind: "object_store",
          holdsEvidence: true,
          sizeGb: 200,
          growthGbPerMonth: 10,
        },
      ],
      jobs: [
        {
          volume: "evidence-store",
          frequencyHours: 12,
          retentionDays: 60,
          lastSuccessAt: `${s.today}T01:00`,
          encrypted: true,
          offsite: true,
          restoreTestedOn: s.inDays(-20),
        },
      ],
    }),
  },
  {
    code: "POE-STO-019",
    screen: "operations",
    group: "storage",
    title: "Did the restore test work?",
    personas: ["admin", "verifier"],
    purpose:
      "After restoring sample portfolios from a backup, compares every file’s fingerprint with the original and finds missing, damaged or unlinked files.",
    fields: [
      F.rows("files", "Files checked", [
        F.text("evidenceId", "Evidence number"),
        F.num("versionNo", "Version", { min: 1, initial: 1 }),
        F.text("before", "Fingerprint before the backup"),
        F.text("after", "Fingerprint after the restore", {
          required: false,
          help: "Leave empty if the file did not come back.",
        }),
      ]),
      F.lines("referencedIds", "Evidence the restored records point to", { required: false }),
    ],
    build: (v) => ({
      before: v.files.map((f: any) => ({
        evidenceId: f.evidenceId,
        versionNo: f.versionNo,
        sha256: f.before,
      })),
      after: v.files.map((f: any) => ({
        evidenceId: f.evidenceId,
        versionNo: f.versionNo,
        sha256: f.after ? f.after : null,
      })),
      referencedIds: v.referencedIds ?? [],
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        `The restore worked (${o.restoredPct}% of files).`,
        `The restore did not fully work (${o.restoredPct}% of files).`,
        undefined,
        [
          ...(list("Missing", o.missing) ?? []),
          ...(list("Damaged", o.corrupted) ?? []),
          ...(list("Records pointing to nothing", o.brokenReferences) ?? []),
        ],
      ),
    sample: () => ({
      files: [{ evidenceId: "EV-1", versionNo: 1, before: "a".repeat(64), after: "a".repeat(64) }],
      referencedIds: ["EV-1"],
    }),
  },
  {
    code: "POE-STO-022",
    screen: "operations",
    group: "storage",
    title: "Record archiving or restoring portfolios",
    personas: ["admin"],
    purpose:
      "Records that portfolios were archived or restored, why, who approved it and whether file integrity was checked. A legal hold blocks archiving.",
    fields: [
      F.pick("operation", "What was done", [
        ["archive", "Archived"],
        ["restore", "Restored"],
      ]),
      F.lines("portfolioIds", "Portfolios"),
      F.text("reason", "Why"),
      F.text("approvedBy", "Approved by"),
      F.lines("legalHoldIds", "Legal holds in place", { required: false }),
      F.yes("integrityVerified", "File integrity was checked afterwards"),
    ],
    build: (v) => ({
      operation: v.operation,
      portfolioIds: v.portfolioIds,
      reason: v.reason,
      approvedBy: v.approvedBy,
      legalHoldIds: v.legalHoldIds ?? [],
      integrityVerified: !!v.integrityVerified,
    }),
    summarise: (o: any) =>
      sum(
        `${o.entry.operation === "archive" ? "Archiving" : "Restore"} of ${n(o.entry.count, "portfolio")} recorded.`,
        "success",
        [
          ["Approved by", o.entry.approvedBy],
          ["Integrity checked", o.entry.integrityVerified ? "Yes" : "No"],
        ],
      ),
    sample: () => ({
      operation: "archive",
      portfolioIds: ["P-1"],
      reason: "Cohort completed and retention period started",
      approvedBy: "Registrar",
      integrityVerified: true,
    }),
  },
  {
    code: "POE-STO-023",
    screen: "operations",
    group: "storage",
    title: "Files with no record, or records with no file",
    personas: ["admin", "verifier"],
    purpose:
      "Compares the files in storage with the records that point to them, and lists files nobody refers to and records whose file is missing.",
    fields: [
      F.lines("dbKeys", "Files the records point to"),
      F.lines("storeKeys", "Files found in storage"),
      F.lines("graceKeys", "Files uploaded in the last few minutes", {
        required: false,
        help: "Leave these out of the result: their records may not be saved yet.",
      }),
    ],
    build: (v) => ({ dbKeys: v.dbKeys, storeKeys: v.storeKeys, graceKeys: v.graceKeys ?? [] }),
    summarise: (o: any) =>
      yesNo(
        !o.orphanFiles.length && !o.danglingRecords.length,
        "Records and files match.",
        "Some records and files do not match.",
        undefined,
        [
          ...(list("Files with no record", o.orphanFiles) ?? []),
          ...(list("Records with no file", o.danglingRecords) ?? []),
        ],
      ),
    sample: () => ({ dbKeys: ["a1", "b2"], storeKeys: ["a1", "b2"] }),
  },

  /* ------------------------------------------------------------------ operations */
  {
    code: "POE-OPS-004",
    screen: "operations",
    group: "health",
    title: "Page through a long list",
    personas: [...STAFF],
    purpose:
      "Shows how a long list is split into pages with a bookmark for the next page, so that nothing is skipped or shown twice while the list changes.",
    fields: [
      F.num("limit", "Rows per page", { min: 1, max: 200, initial: 5 }),
      F.text("cursor", "Bookmark from the previous page", { required: false }),
      F.rows("rows", "Rows", [F.text("id", "Row"), F.text("sortKey", "Sort by")]),
    ],
    build: (v) => ({
      limit: v.limit,
      cursor: v.cursor || undefined,
      rows: v.rows.map((r: any) => ({ id: r.id, sortKey: r.sortKey })),
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.page.length, "row")} on this page.`,
        "neutral",
        [["Bookmark for the next page", o.nextCursor ?? "none, this is the last page"]],
        list(
          "Rows",
          o.page.map((r: any) => r.id),
        ),
      ),
    sample: () => ({
      limit: 2,
      rows: [
        { id: "A", sortKey: "001" },
        { id: "B", sortKey: "002" },
        { id: "C", sortKey: "003" },
      ],
    }),
  },
  {
    code: "POE-OPS-006",
    screen: "operations",
    group: "health",
    title: "Is this request within the rate limit?",
    personas: [...STAFF],
    purpose:
      "Works out whether a sensitive request may go ahead under a rate limit, and how long to wait if not.",
    fields: [
      F.num("capacity", "Requests allowed in a burst", { min: 1, max: 10000, initial: 10 }),
      F.num("refillPerSec", "Requests added back each second", {
        min: 0.01,
        max: 1000,
        initial: 1,
      }),
      F.num("cost", "Cost of this request", { required: false, min: 1, max: 100, initial: 1 }),
      F.num("tokens", "Requests left now", { required: false, min: 0 }),
    ],
    build: (v, x) => ({
      capacity: v.capacity,
      refillPerSec: v.refillPerSec,
      cost: v.cost,
      state:
        v.tokens != null && v.tokens !== ""
          ? { tokens: v.tokens, updatedAtMs: x.now.getTime() }
          : null,
    }),
    summarise: (o: any) =>
      o.allowed
        ? sum(`Allowed. ${Math.floor(o.state.tokens)} requests left.`, "success")
        : sum(`Too fast. Try again in ${o.retryAfterSec} seconds.`, "warning"),
    sample: () => ({ capacity: 10, refillPerSec: 1, cost: 1 }),
  },
  {
    code: "POE-OPS-009",
    screen: "operations",
    group: "health",
    title: "Upload failures",
    personas: ["admin", "verifier"],
    purpose:
      "Counts upload failures in a recent window, shows the top causes and says whether the failure rate is high enough to raise an alert.",
    fields: [
      F.num("windowMin", "Look at the last (minutes)", { min: 1, max: 10080, initial: 60 }),
      F.num("alertAtFailurePct", "Alert when failures reach (%)", {
        min: 1,
        max: 100,
        initial: 20,
      }),
      F.num("minAttempts", "Only alert after at least this many uploads", {
        min: 1,
        max: 1000,
        initial: 10,
      }),
      F.rows("attempts", "Uploads", [
        F.when("at", "When"),
        F.yes("ok", "It worked"),
        F.text("errorKind", "What went wrong", { required: false }),
        F.num("sizeBytes", "Size (bytes)", { required: false, min: 0 }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.now.toISOString(),
      windowMin: v.windowMin,
      alertAtFailurePct: v.alertAtFailurePct,
      minAttempts: v.minAttempts,
      attempts: v.attempts.map((a: any) => ({
        at: iso(a.at),
        ok: !!a.ok,
        errorKind: a.errorKind || undefined,
        sizeBytes: a.sizeBytes,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.alert,
        `${o.failurePct}% of ${n(o.attempts, "upload")} failed. No alert needed.`,
        `${o.failurePct}% of ${n(o.attempts, "upload")} failed. Raise an alert.`,
        [["Why", o.reason]],
        list(
          "Top causes",
          o.topErrors.map((e: any) => `${e.kind}: ${e.count}`),
        ),
      ),
    sample: () => ({
      windowMin: 10080,
      alertAtFailurePct: 20,
      minAttempts: 1,
      attempts: [{ at: new Date().toISOString().slice(0, 16), ok: true }],
    }),
  },
  {
    code: "POE-OPS-014",
    screen: "operations",
    group: "health",
    title: "What happens when a service is down?",
    personas: [...STAFF],
    purpose:
      "For each outside service that is down, shows what stops working, what is queued, what is refused and the notice users will see.",
    fields: [
      F.rows("dependencies", "Outside services", [
        F.text("name", "Service"),
        F.yes("down", "Down now"),
        F.when("since", "Down since", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.now.toISOString(),
      dependencies: v.dependencies.map((d: any) => ({
        name: d.name,
        down: !!d.down,
        since: d.since ? iso(d.since) : undefined,
      })),
    }),
    summarise: (o: any) =>
      sum(
        o.mode === "normal"
          ? "Everything is working normally."
          : o.mode === "degraded"
            ? "Some features are limited."
            : "The system is read-only.",
        o.mode === "normal" ? "success" : "warning",
        o.banner ? [["Notice shown to users", o.banner]] : undefined,
        o.actions
          .filter((a: any) => a.down)
          .map((a: any) => ({
            title: a.dependency,
            items: [
              a.message,
              ...a.queued.map((q: string) => `Queued: ${q}`),
              ...a.refused.map((r: string) => `Refused: ${r}`),
            ],
          })),
      ),
    sample: () => ({ dependencies: [{ name: "Email service", down: false }] }),
  },
  {
    code: "POE-OPS-018",
    screen: "operations",
    group: "health",
    title: "How long to keep operating logs",
    personas: ["admin", "verifier"],
    purpose:
      "Applies your retention days to each kind of log, never going below the security floor or touching logs on a legal hold, and says what would be deleted.",
    fields: [
      F.num("debug", "Keep debug logs (days)", { min: 1, max: 3650, initial: 7 }),
      F.num("info", "Keep information logs (days)", { min: 1, max: 3650, initial: 30 }),
      F.num("warn", "Keep warning logs (days)", { min: 1, max: 3650, initial: 90 }),
      F.num("error", "Keep error logs (days)", { min: 1, max: 3650, initial: 180 }),
      F.num("security", "Keep security logs (days)", { min: 1, max: 3650, initial: 365 }),
      F.num("securityFloorDays", "Security logs are never kept less than (days)", {
        min: 1,
        max: 3650,
        initial: 365,
      }),
      F.rows("entries", "Logs to check", [
        F.pick("level", "Kind", [
          ["debug", "Debug"],
          ["info", "Information"],
          ["warn", "Warning"],
          ["error", "Error"],
          ["security", "Security"],
        ]),
        F.date("at", "Date"),
        F.yes("legalHold", "On a legal hold"),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      securityFloorDays: v.securityFloorDays,
      retentionDays: {
        debug: v.debug,
        info: v.info,
        warn: v.warn,
        error: v.error,
        security: v.security,
      },
      entries: v.entries.map((e: any, i: number) => ({
        id: `LOG-${i + 1}`,
        level: e.level,
        at: e.at,
        legalHold: !!e.legalHold,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.problems.length,
        `${n(o.purge.length, "log")} would be deleted, ${o.keep} kept.`,
        "The retention settings have problems.",
        Object.entries(o.byLevel).map(
          ([k, c]: any) => [k, `delete ${c.purge}, keep ${c.keep}`] as [string, string],
        ),
        [
          ...(list("Held back by a legal hold", o.heldBack) ?? []),
          ...(list("Problems", o.problems) ?? []),
        ],
      ),
    sample: (s) => ({
      debug: 7,
      info: 30,
      warn: 90,
      error: 180,
      security: 365,
      securityFloorDays: 365,
      entries: [{ level: "debug", at: s.inDays(-20) }],
    }),
  },
  {
    code: "POE-OPS-023",
    screen: "operations",
    group: "health",
    title: "Capacity claims: assumed or measured?",
    personas: ["admin", "verifier"],
    purpose:
      "Checks each capacity statement is labelled as an assumption or a measurement, and that every measurement has a reference, a date and an environment.",
    fields: [
      F.rows("statements", "Statements", [
        F.text("text", "Statement"),
        F.pick("kind", "It is", [
          ["assumption", "An assumption"],
          ["measured", "Measured"],
        ]),
        F.text("measurementRef", "Test reference", { required: false }),
        F.date("measuredOn", "Measured on", { required: false }),
        F.text("environment", "Environment tested", { required: false }),
      ]),
    ],
    build: (v) => ({
      statements: v.statements.map((s: any, i: number) => ({
        id: `CAP-${i + 1}`,
        text: s.text,
        kind: s.kind,
        measurementRef: s.measurementRef || undefined,
        measuredOn: s.measuredOn || undefined,
        environment: s.environment || undefined,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `${n(o.assumptions, "assumption")} and ${n(o.measured, "measurement")}, all labelled correctly.`,
        "Some statements need attention.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      statements: [
        { text: "The system should handle about 200 learners at once", kind: "assumption" },
      ],
    }),
  },
  {
    code: "POE-OPS-024",
    screen: "operations",
    group: "health",
    title: "Check a performance claim",
    personas: [...STAFF],
    purpose:
      "Checks a statement about how many people the system handles at once against the load tests that were actually run. No test, no claim.",
    fields: [
      F.text("claim", "Statement"),
      F.rows(
        "loadTests",
        "Load tests that were run",
        [
          F.text("id", "Test reference"),
          F.num("concurrentUsers", "People at once", { min: 1 }),
          F.yes("passed", "It passed"),
          F.text("environment", "Environment"),
          F.date("runOn", "Run on"),
        ],
        { required: false },
      ),
    ],
    build: (v) => ({
      claim: v.claim,
      loadTests: (v.loadTests ?? []).map((t: any) => ({
        id: t.id,
        concurrentUsers: t.concurrentUsers,
        passed: !!t.passed,
        environment: t.environment,
        runOn: t.runOn,
      })),
    }),
    summarise: (o: any) =>
      sum(
        `Allowed. The most people at once proven by a passing test is ${o.maxValidatedUsers}.`,
        "success",
      ),
    sample: () => ({ claim: "The portfolio system is built for small colleges." }),
  },
  {
    code: "POE-AUTO-023",
    screen: "operations",
    group: "health",
    title: "Is the start-up configuration safe?",
    personas: [...ADMINS],
    purpose:
      "Checks the settings used to start the system: secret strength, data folder, public address, and test shortcuts that must never be on in production.",
    fields: [
      F.pick("env", "Where it runs", [
        ["production", "Live (production)"],
        ["development", "Development"],
        ["test", "Testing"],
      ]),
      F.text("secret", "Secret key", {
        help: "Use a long random value. It is never stored or shown again.",
      }),
      F.text("dataDir", "Data folder", { required: false }),
      F.text("publicBaseUrl", "Public web address", { required: false }),
      F.num("port", "Port", { required: false, min: 1, max: 65535 }),
      F.num("tzOffsetMinutes", "Time zone offset from UTC (minutes)", {
        required: false,
        min: -720,
        max: 840,
        initial: 180,
      }),
      F.yes("allowDevActorHeader", "Allow the development sign-in shortcut"),
    ],
    build: (v) => ({
      env: v.env,
      secret: v.secret,
      dataDir: v.dataDir || null,
      publicBaseUrl: v.publicBaseUrl || undefined,
      port: v.port,
      tzOffsetMinutes: v.tzOffsetMinutes,
      allowDevActorHeader: !!v.allowDevActorHeader,
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        "The configuration is safe to start with.",
        "The configuration has problems.",
        [["Secret strength", `${o.secretEntropyBits} bits`]],
        list(
          "Findings",
          (o.findings ?? []).map((f: any) =>
            typeof f === "string" ? f : `${f.level ?? ""} ${f.message ?? JSON.stringify(f)}`.trim(),
          ),
        ),
      ),
    sample: () => ({
      env: "development",
      secret: "q7Zk-91xPLm3-vT2rYb8-Hd4Wn6Ec0sA",
      dataDir: "./data",
      tzOffsetMinutes: 180,
    }),
  },
];

void csv;
