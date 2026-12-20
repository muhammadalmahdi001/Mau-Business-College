import * as F from "./fields";
import { sum, yesNo, type Feature } from "./kit";

/* Batch F11 (fifth part): evidence capture checks and verification. Each of these was a generated JSON form. They are
 * now forms with labelled questions. Where a stored item exists (an evidence item, a portfolio) it is picked from a
 * list and the system reads its details; the person never types an id or a hash that the system already holds. */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const CAPTURERS = ["learner", "trainer", "assessor"] as const;
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;

const IMAGE_TYPES: Array<[string, string]> = [
  ["image/jpeg", "JPEG photo"],
  ["image/png", "PNG picture"],
  ["image/webp", "WebP picture"],
];
const SEVERITY: Array<[string, string]> = [
  ["minor", "Minor"],
  ["major", "Major"],
  ["critical", "Critical"],
];

export const SPECS_E5: Feature[] = [
  /* ------------------------------------------------------------------ files and media */
  {
    code: "POE-EVID-002",
    screen: "capture",
    group: "files",
    title: "Check a set of photographs",
    personas: [...CAPTURERS],
    purpose:
      "Checks a sequence of photographs: sizes, types, descriptions for people who cannot see them, order, and gaps in time between them.",
    fields: [
      F.num("expectedSteps", "Steps the photographs should show", {
        required: false,
        min: 1,
        max: 200,
      }),
      F.num("maxGapMinutes", "Longest gap allowed between photographs (minutes)", {
        required: false,
        min: 1,
        max: 1440,
      }),
      F.rows("images", "Photographs", [
        F.when("capturedAt", "Taken at"),
        F.pick("mime", "Picture type", IMAGE_TYPES),
        F.num("widthPx", "Width (pixels)", { min: 1, max: 20000 }),
        F.num("heightPx", "Height (pixels)", { min: 1, max: 20000 }),
        F.text("altText", "Description for someone who cannot see it", { required: false }),
      ]),
    ],
    build: (v) => ({
      expectedSteps: v.expectedSteps,
      maxGapMinutes: v.maxGapMinutes,
      images: v.images.map((img: any, i: number) => ({
        id: `IMG-${i + 1}`,
        capturedAt: img.capturedAt,
        mime: img.mime,
        widthPx: img.widthPx,
        heightPx: img.heightPx,
        altText: img.altText,
        sequenceNo: i + 1,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `The ${n(o.orderedIds.length, "photograph")} are in order and complete.`,
        "The photographs need attention.",
        [["Time covered", `${o.spanMinutes} minutes`]],
        list("To fix", o.problems),
      ),
    sample: (s) => ({
      expectedSteps: 2,
      maxGapMinutes: 60,
      images: [
        {
          capturedAt: `${s.today}T09:00`,
          mime: "image/jpeg",
          widthPx: 1600,
          heightPx: 1200,
          altText: "Marking out the joint on pine",
        },
        {
          capturedAt: `${s.today}T09:30`,
          mime: "image/jpeg",
          widthPx: 1600,
          heightPx: 1200,
          altText: "Finished tenon beside the mortise",
        },
      ],
    }),
  },
  {
    code: "POE-EVID-003",
    screen: "capture",
    group: "files",
    title: "Check a video",
    personas: [...CAPTURERS],
    purpose:
      "Checks a video against the limits for length and size, and that it shows the learner performing and has captions or a transcript.",
    fields: [
      F.pick("mime", "Video type", [
        ["video/mp4", "MP4"],
        ["video/webm", "WebM"],
        ["video/quicktime", "QuickTime"],
      ]),
      F.num("durationSec", "Length (seconds)", { min: 1, max: 36000 }),
      F.num("sizeBytes", "File size (bytes)", { min: 1 }),
      F.date("recordedOn", "Recorded on"),
      F.yes("hasAudio", "It has sound"),
      F.yes("showsLearnerPerforming", "It shows the learner doing the task"),
      F.yes("captionsProvided", "Captions are provided"),
      F.yes("transcriptProvided", "A transcript is provided"),
      F.num("minDurationSec", "Shortest allowed (seconds)", { min: 0, initial: 10 }),
      F.num("maxDurationSec", "Longest allowed (seconds)", { min: 1, initial: 600 }),
      F.num("maxBytes", "Largest allowed (bytes)", { min: 1, initial: 200000000 }),
    ],
    build: (v) => ({
      video: {
        mime: v.mime,
        durationSec: v.durationSec,
        sizeBytes: v.sizeBytes,
        hasAudio: !!v.hasAudio,
        captionsProvided: !!v.captionsProvided,
        transcriptProvided: !!v.transcriptProvided,
        showsLearnerPerforming: !!v.showsLearnerPerforming,
        recordedOn: v.recordedOn,
      },
      rules: {
        maxDurationSec: v.maxDurationSec,
        maxBytes: v.maxBytes,
        minDurationSec: v.minDurationSec,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The video meets the rules.",
        "The video does not meet the rules.",
        [["Quality", `${o.bitrateKbps} kbps`]],
        list("To fix", o.problems),
      ),
    sample: (s) => ({
      mime: "video/mp4",
      durationSec: 120,
      sizeBytes: 30000000,
      recordedOn: s.today,
      hasAudio: true,
      showsLearnerPerforming: true,
      captionsProvided: true,
      transcriptProvided: false,
      minDurationSec: 10,
      maxDurationSec: 600,
      maxBytes: 200000000,
    }),
  },
  {
    code: "POE-EVID-004",
    screen: "capture",
    group: "files",
    title: "Check an audio recording",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Checks an audio recording: that every speaker agreed to be recorded, and that a transcript, if there is one, matches the length of the recording.",
    fields: [
      F.pick("mime", "Audio type", [
        ["audio/mpeg", "MP3"],
        ["audio/mp4", "M4A"],
        ["audio/wav", "WAV"],
      ]),
      F.num("durationSec", "Length (seconds)", { min: 1, max: 36000 }),
      F.num("sizeBytes", "File size (bytes)", { min: 1 }),
      F.date("recordedOn", "Recorded on"),
      F.area("transcript", "Transcript", {
        help: "A transcript is required so the recording can be read as well as heard.",
      }),
      F.rows("speakers", "People speaking", [
        F.text("label", "Name or label"),
        F.pick("role", "Role", [
          ["learner", "Learner"],
          ["assessor", "Assessor"],
          ["customer", "Customer"],
          ["other", "Someone else"],
        ]),
        F.yes("consentRecorded", "Agreed to be recorded"),
      ]),
    ],
    build: (v) => ({
      audio: {
        mime: v.mime,
        durationSec: v.durationSec,
        sizeBytes: v.sizeBytes,
        transcript: v.transcript || undefined,
        recordedOn: v.recordedOn,
        speakers: v.speakers.map((p: any) => ({
          label: p.label,
          role: p.role,
          consentRecorded: !!p.consentRecorded,
        })),
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The recording is acceptable.",
        "The recording needs attention.",
        o.transcriptWordsPerMinute != null
          ? [["Transcript pace", `${o.transcriptWordsPerMinute} words a minute`]]
          : undefined,
        list("To fix", o.problems),
      ),
    sample: (s) => ({
      mime: "audio/mp4",
      durationSec: 10,
      sizeBytes: 900000,
      recordedOn: s.today,
      transcript:
        "I check the joint with a try square, then I test the fit before gluing the frame together.",
      speakers: [{ label: "Learner", role: "learner", consentRecorded: true }],
    }),
  },
  {
    code: "POE-EVID-005",
    screen: "capture",
    group: "files",
    title: "Check a spreadsheet of results",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Checks pasted spreadsheet data against the columns you expect, counts rows, summarises the numbers and warns about cells that look like formulas.",
    fields: [
      F.area("csv", "Spreadsheet contents", { help: "Paste the rows with a heading line." }),
      F.num("maxRows", "Most rows allowed", { required: false, min: 1, max: 100000 }),
      F.rows("expectedColumns", "Columns expected", [
        F.text("name", "Column heading"),
        F.pick("type", "Contains", [
          ["number", "Numbers"],
          ["text", "Text"],
          ["date", "Dates"],
        ]),
      ]),
    ],
    build: (v) => ({
      csv: v.csv,
      maxRows: v.maxRows,
      expectedColumns: v.expectedColumns.map((c: any) => ({ name: c.name, type: c.type })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `${n(o.rowCount, "row")} read.`,
        "The spreadsheet has problems.",
        [
          ["Cells that look like formulas", String(o.formulaLikeCells)],
          ...Object.entries(o.numericSummary).map(
            ([k, s]: any) => [k, `min ${s.min}, max ${s.max}, total ${s.sum}`] as [string, string],
          ),
        ],
        list("To fix", o.problems),
      ),
    sample: () => ({
      csv: "part,length_mm\nrail,600\nstile,900\n",
      expectedColumns: [
        { name: "part", type: "text" },
        { name: "length_mm", type: "number" },
      ],
    }),
  },
  {
    code: "POE-EVID-006",
    screen: "capture",
    group: "files",
    title: "Check a bundle of source files",
    personas: ["learner", "trainer"],
    purpose:
      "Checks a bundle of files before accepting it: too many files, too much data, or a compression ratio that suggests a decompression bomb.",
    fields: [
      F.num("maxFiles", "Most files allowed", { min: 1, initial: 200 }),
      F.num("maxTotalBytes", "Most data allowed (bytes)", { min: 1, initial: 200000000 }),
      F.num("maxRatio", "Highest compression ratio allowed", { min: 1, initial: 50 }),
      F.rows("entries", "Files in the bundle", [
        F.text("path", "File name and folder"),
        F.num("sizeBytes", "Size (bytes)", { min: 0 }),
        F.num("compressedBytes", "Size when compressed (bytes)", { required: false, min: 0 }),
      ]),
    ],
    build: (v) => ({
      limits: { maxFiles: v.maxFiles, maxTotalBytes: v.maxTotalBytes, maxRatio: v.maxRatio },
      entries: v.entries.map((e: any) => ({
        path: e.path,
        sizeBytes: e.sizeBytes,
        compressedBytes: e.compressedBytes,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.safe,
        `Safe: ${n(o.fileCount, "file")}, ${o.totalBytes} bytes.`,
        "Not safe to accept.",
        undefined,
        list("Problems", o.problems),
      ),
    sample: () => ({
      maxFiles: 200,
      maxTotalBytes: 200000000,
      maxRatio: 50,
      entries: [{ path: "design/plan.pdf", sizeBytes: 400000, compressedBytes: 300000 }],
    }),
  },
  {
    code: "POE-EVID-009",
    screen: "capture",
    group: "observed",
    title: "Demonstration in an approved workshop",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Checks that a demonstration took place in an approved environment, with a safety briefing and an observer where the task is hazardous.",
    fields: [
      F.portfolio(),
      F.criteria({ dependsOn: "portfolioId", label: "Criteria the demonstration covers" }),
      F.text("environmentId", "Workshop or site"),
      F.yes("approved", "This place is approved for assessment"),
      F.text("approvalRef", "Approval reference", { required: false }),
      F.date("performedOn", "Performed on"),
      F.num("durationMin", "Minutes taken", { min: 1, max: 1440 }),
      F.lines("equipment", "Equipment used"),
      F.yes("safetyBriefed", "A safety briefing was given"),
      F.yes("hazardousTask", "The task is hazardous"),
      F.staff({ id: "observerId", label: "Observer", required: false }),
    ],
    build: (v) => ({
      environment: {
        id: v.environmentId,
        approved: !!v.approved,
        approvalRef: v.approvalRef || undefined,
      },
      performedOn: v.performedOn,
      durationMin: v.durationMin,
      criterionIds: v.criterionIds,
      equipment: v.equipment,
      safetyBriefed: !!v.safetyBriefed,
      hazardousTask: !!v.hazardousTask,
      observerId: v.observerId,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The demonstration record is valid.",
        "The record needs attention.",
        undefined,
        list("To fix", o.problems),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      criterionIds: s.criteria.slice(0, 1),
      environmentId: "Workshop 1",
      approved: true,
      approvalRef: "APP-7",
      performedOn: s.today,
      durationMin: 45,
      equipment: ["Tenon saw"],
      safetyBriefed: true,
    }),
  },
  {
    code: "POE-EVID-013",
    screen: "capture",
    group: "describe",
    title: "Testimonial from someone else",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Checks a testimonial from an employer or customer: who wrote it, whether they can be reached, a declaration of truth, and which tasks it describes.",
    fields: [
      F.text("name", "Name of the person who wrote it"),
      F.pick("relationship", "Their link to the learner", [
        ["employer", "Employer"],
        ["supervisor", "Supervisor"],
        ["customer", "Customer"],
        ["colleague", "Colleague"],
        ["community_member", "Community member"],
        ["other_professional", "Another professional"],
      ]),
      F.text("contact", "How to reach them"),
      F.yes("contactVerified", "The contact has been checked"),
      F.yes("isFamilyMember", "They are a family member"),
      F.area("statement", "What they say", { help: "At least 40 words." }),
      F.date("writtenOn", "Written on"),
      F.yes("declarationOfTruth", "They declare it is true"),
      F.lines("tasksDescribed", "Tasks they describe"),
    ],
    build: (v) => ({
      author: {
        name: v.name,
        relationship: v.relationship,
        contact: v.contact,
        contactVerified: !!v.contactVerified,
        isFamilyMember: !!v.isFamilyMember,
      },
      statement: v.statement,
      writtenOn: v.writtenOn,
      declarationOfTruth: !!v.declarationOfTruth,
      tasksDescribed: v.tasksDescribed,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "Accepted as supporting evidence.",
        "The testimonial needs attention.",
        [["Weight", o.weight]],
        list("To fix", o.problems),
      ),
    sample: (s) => ({
      name: "M. Oduor",
      relationship: "supervisor",
      contact: "0700 000 000",
      contactVerified: true,
      statement:
        "The learner built and fitted three door frames under my supervision over one week at our workshop. Each frame was measured, squared and checked before fixing, the finish was neat, the work was ready on time, and the learner kept the work area tidy and safe throughout.",
      writtenOn: s.today,
      declarationOfTruth: true,
      tasksDescribed: ["Fitted door frames"],
    }),
  },
  {
    code: "POE-EVID-023",
    screen: "capture",
    group: "files",
    title: "Check a scanned signed document",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Checks a scan is clear enough, and that everyone who had to sign has signed with a date that matches the document.",
    fields: [
      F.num("pages", "Pages", { min: 1, max: 500 }),
      F.num("dpi", "Scan quality (dots per inch)", { min: 50, max: 1200, initial: 300 }),
      F.pick("mime", "File type", [
        ["application/pdf", "PDF"],
        ["image/jpeg", "JPEG"],
        ["image/png", "PNG"],
      ]),
      F.yes("legible", "Every page can be read"),
      F.date("documentDate", "Date on the document", { required: false }),
      F.date("scannedOn", "Scanned on"),
      F.lines("requiredSignatories", "Who must sign"),
      F.rows("attested", "Signatures on the page", [
        F.text("role", "Role"),
        F.yes("signed", "Signed"),
        F.date("dateOnDocument", "Date beside the signature", { required: false }),
      ]),
    ],
    build: (v) => ({
      scan: { pages: v.pages, dpi: v.dpi, mime: v.mime, legible: !!v.legible },
      requiredSignatories: v.requiredSignatories,
      attested: v.attested.map((a: any) => ({
        role: a.role,
        signed: !!a.signed,
        dateOnDocument: a.dateOnDocument,
      })),
      documentDate: v.documentDate,
      scannedOn: v.scannedOn,
    }),
    summarise: (o: any) =>
      yesNo(o.valid, "The scan is acceptable.", "The scan needs attention.", undefined, [
        ...(list("Still to sign", o.missingSignatories) ?? []),
        ...(list("To fix", o.problems) ?? []),
      ]),
    sample: (s) => ({
      pages: 2,
      dpi: 300,
      mime: "application/pdf",
      legible: true,
      documentDate: s.today,
      scannedOn: s.today,
      requiredSignatories: ["Supervisor"],
      attested: [{ role: "Supervisor", signed: true, dateOnDocument: s.today }],
    }),
  },
  {
    code: "POE-EVID-022",
    screen: "workplace",
    group: "learner",
    title: "Check a workplace log entry",
    personas: ["learner", "trainer"],
    purpose:
      "Checks one day’s log: the day falls in the placement, the hours are believable, tasks name the skills used, and the supervisor has signed.",
    fields: [
      F.date("start", "Placement starts"),
      F.date("end", "Placement ends"),
      F.num("dailyMaxHours", "Most hours in a day", {
        required: false,
        min: 1,
        max: 24,
        initial: 10,
      }),
      F.date("date", "Day of the entry"),
      F.text("startTime", "Started at", { help: "For example 08:00" }),
      F.text("endTime", "Finished at", { help: "For example 17:00" }),
      F.yes("supervisorSigned", "The supervisor has signed this day"),
      F.rows("tasks", "Tasks done", [
        F.text("description", "What was done"),
        F.text("skills", "Skills used", { help: "Separate with commas." }),
      ]),
    ],
    build: (v, x) => ({
      placement: { start: v.start, end: v.end, dailyMaxHours: v.dailyMaxHours },
      entry: {
        date: v.date,
        startTime: v.startTime,
        endTime: v.endTime,
        supervisorSigned: !!v.supervisorSigned,
        enteredOn: x.today,
        tasks: v.tasks.map((t: any) => ({
          description: t.description,
          skillsUsed: String(t.skills ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        })),
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `${o.hours} hours logged${o.late ? " (entered late)" : ""}.`,
        "The log entry needs attention.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: (s) => ({
      start: s.inDays(-20),
      end: s.inDays(40),
      dailyMaxHours: 10,
      date: s.today,
      startTime: "08:00",
      endTime: "16:30",
      supervisorSigned: true,
      tasks: [
        {
          description: "Fitted door frames in the new classroom block",
          skills: "measuring, squaring, fixing",
        },
      ],
    }),
  },

  /* ------------------------------------------------------------------ keeping and changing evidence */
  {
    code: "POE-EVID-040",
    screen: "capture",
    group: "organise",
    title: "Move evidence from draft to submitted",
    personas: ["learner", "trainer"],
    purpose:
      "Checks whether an evidence item may move to the next stage. A draft needs a description and a mapping; staged items need a valid file.",
    fields: [
      F.pick("status", "Where it is now", [
        ["draft", "Draft"],
        ["staged", "Staged"],
        ["submitted", "Submitted"],
        ["returned", "Returned to the learner"],
      ]),
      F.pick("to", "Where you want to move it", [
        ["draft", "Draft"],
        ["staged", "Staged"],
        ["submitted", "Submitted"],
      ]),
      F.yes("hasMapping", "It is linked to at least one criterion"),
      F.yes("hasDescription", "It has a description"),
      F.yes("validFile", "The file passed its checks"),
    ],
    build: (v) => ({
      status: v.status,
      to: v.to,
      checks: {
        hasMapping: !!v.hasMapping,
        hasDescription: !!v.hasDescription,
        validFile: !!v.validFile,
      },
    }),
    summarise: (o: any) => sum(`It may move. The status is now “${o.status}”.`, "success"),
    sample: () => ({
      status: "draft",
      to: "staged",
      hasMapping: true,
      hasDescription: true,
      validFile: true,
    }),
  },
  {
    code: "POE-EVID-041",
    screen: "capture",
    group: "organise",
    title: "Replace an evidence file safely",
    personas: ["learner", "trainer"],
    purpose:
      "Compares a new file with the one already stored. The same file changes nothing; a draft is replaced; a submitted item becomes a new version and the old one is kept.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.text("incomingSha256", "Fingerprint of the new file", {
        help: "Shown when you pick the file. It tells the system whether the file has really changed.",
      }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      return {
        existing: {
          id: e.id,
          status: e.status as string,
          version: e.version ?? 1,
          sha256: e.sha256,
        },
        incomingSha256: v.incomingSha256,
        newId: `${e.id}-v${(e.version ?? 1) + 1}`,
      };
    },
    summarise: (o: any) =>
      o.action === "no_change"
        ? sum("The new file is identical. Nothing changes.", "neutral")
        : o.action === "replace_in_place"
          ? sum("This is still a draft, so the file will be replaced.", "success")
          : sum(
              `A new version will be made (version ${o.next?.version}). The earlier version is kept.`,
              "success",
            ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      incomingSha256: "e".repeat(64),
    }),
  },
  {
    code: "POE-EVID-042",
    screen: "capture",
    group: "organise",
    title: "Withdraw or resubmit evidence",
    personas: ["learner", "trainer"],
    purpose:
      "Checks whether evidence can be withdrawn (not while under review) or resubmitted (not past the allowed number of times), and says why.",
    fields: [
      F.pick("status", "Where the evidence is now", [
        ["submitted", "Submitted"],
        ["returned", "Returned"],
        ["withdrawn", "Withdrawn"],
      ]),
      F.num("resubmissions", "Times already resubmitted", { min: 0, max: 20, initial: 0 }),
      F.num("maxResubmissions", "Times it may be resubmitted", {
        required: false,
        min: 1,
        max: 20,
        initial: 3,
      }),
      F.pick("action", "What you want to do", [
        ["withdraw", "Withdraw it"],
        ["resubmit", "Resubmit it"],
      ]),
      F.yes("underReview", "An assessor is reviewing it now"),
      F.text("reason", "Why", { help: "At least 5 characters." }),
    ],
    build: (v) => ({
      evidence: { status: v.status, resubmissions: v.resubmissions },
      action: v.action,
      reason: v.reason,
      maxResubmissions: v.maxResubmissions,
      underReview: !!v.underReview,
    }),
    summarise: (o: any) =>
      sum(
        `Allowed. The status is now “${o.status}” after ${n(o.resubmissions, "resubmission")}.`,
        "success",
      ),
    sample: () => ({
      status: "submitted",
      resubmissions: 0,
      maxResubmissions: 3,
      action: "withdraw",
      reason: "Wrong photo uploaded",
    }),
  },
  {
    code: "POE-EVID-050",
    screen: "records",
    group: "exports",
    title: "Export evidence details",
    personas: ["learner", "trainer", "assessor", "verifier", "admin"],
    purpose:
      "Prepares the details (not the files) of every evidence item in a portfolio and its criteria links as one sealed record, with chosen fields removed.",
    fields: [
      F.portfolio(),
      F.lines("redact", "Fields to leave out", {
        required: false,
        help: "For example sha256 or contributionStatement.",
      }),
    ],
    build: (v, x) => {
      const ev = x.evidenceOf(v.portfolioId);
      return {
        evidence: ev,
        mappings: ev.flatMap((e) =>
          (e.criterionIds ?? []).map((c) => ({ evidenceId: e.id, criterionId: c })),
        ),
        redact: v.redact ?? [],
      };
    },
    summarise: (o: any) =>
      sum(`Details of ${n(o.count, "evidence item")} prepared.`, "success", [
        ["Seal (fingerprint)", o.metadataSha256],
      ]),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },

  /* ------------------------------------------------------------------ verification */
  {
    code: "POE-VER-009",
    screen: "verification",
    group: "moderation",
    title: "Verify evidence on four questions",
    personas: ["verifier"],
    purpose:
      "Records, item by item, whether evidence is authentic, valid, current and sufficient, and reaches a verdict that names every item that failed.",
    fields: [
      F.portfolio(),
      F.rows("findings", "Findings", [
        F.evidence(),
        F.pick("dimension", "Question", [
          ["authenticity", "Is it the learner’s own work (authentic)?"],
          ["validity", "Does it show the right skill (valid)?"],
          ["currency", "Is it recent enough (current)?"],
          ["sufficiency", "Is there enough of it (sufficient)?"],
        ]),
        F.yes("ok", "Yes"),
        F.text("note", "Note", { required: false }),
      ]),
    ],
    build: (v) => ({
      findings: v.findings.map((f: any) => ({
        evidenceId: f.evidenceId,
        dimension: f.dimension,
        ok: !!f.ok,
        note: f.note,
      })),
    }),
    summarise: (o: any) => {
      const verdicts: Record<string, string> = {
        confirmed: "Confirmed.",
        confirmed_with_actions: "Confirmed, with actions to follow.",
        not_confirmed: "Not confirmed.",
        incomplete: "Incomplete. Not every question has been answered.",
      };
      return sum(
        verdicts[o.verdict] ?? o.verdict,
        o.verdict === "confirmed" ? "success" : "warning",
        Object.entries(o.byDimension).map(
          ([k, c]: any) => [k, `${c.checked} checked, ${c.failed} failed`] as [string, string],
        ),
        [
          ...(list("Evidence that failed", o.failedEvidence) ?? []),
          ...(list("Questions not asked", o.missingDimensions) ?? []),
        ],
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      findings: ["authenticity", "validity", "currency", "sufficiency"].map((dimension) => ({
        evidenceId: s.evidence,
        dimension,
        ok: true,
      })),
    }),
  },
  {
    code: "POE-VER-011",
    screen: "verification",
    group: "follow",
    title: "Record a verifier finding",
    personas: ["verifier", "admin"],
    purpose:
      "Records a finding about a portfolio, an evidence item, a decision or an assessor, with its severity and the evidence it rests on.",
    fields: [
      F.portfolio(),
      F.pick("subjectKind", "What the finding is about", [
        ["portfolio", "The portfolio"],
        ["evidence", "An evidence item"],
        ["decision", "A decision"],
        ["assessor", "An assessor"],
      ]),
      F.text("category", "Kind of problem", {
        help: "For example insufficient evidence or unclear rationale.",
      }),
      F.pick("severity", "How serious", SEVERITY),
      F.area("description", "What you found"),
      F.evidenceMany({ label: "Evidence it rests on" }),
    ],
    build: (v, x) => ({
      verifierId: x.actorId,
      finding: {
        subjectKind: v.subjectKind,
        subjectId: v.portfolioId,
        category: v.category,
        severity: v.severity,
        description: v.description,
        evidenceRefs: v.evidenceIds ?? [],
      },
    }),
    summarise: (o: any) =>
      sum(
        `Finding ${o.record.id} recorded as ${o.record.severity}.`,
        o.record.severity === "critical" ? "warning" : "success",
        [
          ["About", o.record.subjectKind],
          ["Kind", o.record.category],
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      subjectKind: "portfolio",
      category: "insufficient evidence",
      severity: "minor",
      description: "Two criteria in unit one rest on a single photograph.",
      evidenceIds: [s.evidence],
    }),
  },
  {
    code: "POE-VER-012",
    screen: "verification",
    group: "follow",
    title: "Set a corrective action for a finding",
    personas: ["verifier", "admin"],
    purpose:
      "Gives a finding a corrective action, a person responsible and a due date, and refuses a date later than the policy allows for that severity.",
    fields: [
      F.text("findingId", "Finding number"),
      F.pick("severity", "How serious the finding is", SEVERITY),
      F.text("findingText", "What was found"),
      F.area("description", "What must be done"),
      F.staff({ id: "assigneeId", label: "Who will do it" }),
      F.date("dueOn", "Due on"),
      F.num("minorDays", "Days allowed for a minor finding", { min: 1, max: 365, initial: 60 }),
      F.num("majorDays", "Days allowed for a major finding", { min: 1, max: 365, initial: 30 }),
      F.num("criticalDays", "Days allowed for a critical finding", {
        min: 1,
        max: 365,
        initial: 7,
      }),
    ],
    build: (v, x) => ({
      createdOn: x.today,
      finding: { id: v.findingId, severity: v.severity, text: v.findingText },
      action: { description: v.description, assigneeId: v.assigneeId, dueOn: v.dueOn },
      severityDueDays: { minor: v.minorDays, major: v.majorDays, critical: v.criticalDays },
    }),
    summarise: (o: any) =>
      sum(`Action ${o.action.id} set, due ${o.action.dueOn}.`, "success", [
        ["Status", o.action.status],
      ]),
    sample: (s) => ({
      findingId: "FND-1",
      severity: "minor",
      findingText: "Two criteria rest on one photograph",
      description: "Collect a second piece of evidence for each of the two criteria",
      assigneeId: s.trainer,
      dueOn: s.inDays(20),
      minorDays: 60,
      majorDays: 30,
      criticalDays: 7,
    }),
  },
  {
    code: "POE-VER-014",
    screen: "verification",
    group: "follow",
    title: "Are corrective actions being completed?",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Counts open and overdue corrective actions, shows completion and lists those waiting for a verifier to confirm they are closed.",
    fields: [
      F.rows("actions", "Actions", [
        F.text("label", "Action"),
        F.staff({ id: "assigneeId", label: "Who" }),
        F.date("dueOn", "Due on"),
        F.pick("status", "Status", [
          ["open", "Open"],
          ["in_progress", "In progress"],
          ["completed", "Completed"],
          ["verified_closed", "Closed and checked"],
        ]),
        F.pick("severity", "How serious", SEVERITY),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      actions: v.actions.map((a: any, i: number) => ({
        id: `ACT-${i + 1}`,
        assigneeId: a.assigneeId,
        dueOn: a.dueOn,
        status: a.status,
        severity: a.severity,
      })),
    }),
    summarise: (o: any, v) => {
      const name = (id: string) => v.actions?.[Number(id.replace("ACT-", "")) - 1]?.label ?? id;
      return sum(
        `${o.completionPct}% complete. ${n(o.open, "action")} open.`,
        o.overdue.length ? "warning" : "success",
        undefined,
        [
          ...(list(
            "Overdue",
            o.overdue.map((a: any) => `${name(a.id)}: ${a.daysOverdue} days late (${a.severity})`),
          ) ?? []),
          ...(list("Waiting for a verifier to confirm", o.awaitingClosureVerification.map(name)) ??
            []),
        ],
      );
    },
    sample: (s) => ({
      actions: [
        {
          label: "Collect second evidence",
          assigneeId: s.trainer,
          dueOn: s.inDays(10),
          status: "open",
          severity: "minor",
        },
      ],
    }),
  },
  {
    code: "POE-VER-015",
    screen: "verification",
    group: "moderation",
    title: "Approve or return a portfolio",
    personas: ["verifier"],
    purpose:
      "Records the verifier’s decision on a portfolio. It refuses approval while critical findings are open and asks for a written reason otherwise.",
    fields: [
      F.portfolio(),
      F.pick("outcome", "Decision", [
        ["approve", "Approve"],
        ["return", "Return to the assessor"],
      ]),
      F.num("findingsOpen", "Findings still open", { min: 0, max: 999, initial: 0 }),
      F.num("criticalFindingsOpen", "Critical findings still open", {
        min: 0,
        max: 999,
        initial: 0,
      }),
      F.area("reason", "Reason", {
        required: false,
        help: "At least 20 characters when returning, or approving with open findings.",
      }),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        portfolio: { id: p.id, assessorId: p.assessorId ?? "", learnerId: p.learnerId },
        outcome: v.outcome,
        findingsOpen: v.findingsOpen,
        criticalFindingsOpen: v.criticalFindingsOpen,
        reason: v.reason,
      };
    },
    summarise: (o: any) =>
      sum(
        o.decision.outcome === "approve" ? "Approved." : "Returned to the assessor.",
        o.decision.outcome === "approve" ? "success" : "warning",
        [["Decided", o.decision.at]],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      outcome: "approve",
      findingsOpen: 0,
      criticalFindingsOpen: 0,
    }),
  },
  {
    code: "POE-VER-019",
    screen: "verification",
    group: "follow",
    title: "Where should a dispute go?",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Works out which level should handle an assessment dispute from how long it has been open, earlier escalations and whether an allegation is involved.",
    fields: [
      F.pick("raisedBy", "Raised by", [
        ["assessor", "An assessor"],
        ["verifier", "A verifier"],
        ["learner", "The learner"],
      ]),
      F.pick("outcomeAtStake", "What is at stake", [
        ["competence", "The competence decision"],
        ["process", "The way it was handled"],
        ["both", "Both"],
      ]),
      F.num("daysOpen", "Days it has been open", { min: 0, max: 999 }),
      F.num("priorEscalations", "Times already escalated", { min: 0, max: 10, initial: 0 }),
      F.yes("involvesAllegation", "It involves an allegation against someone"),
      F.text("allegationHandler", "Who handles allegations"),
      F.rows("levels", "Escalation levels, lowest first", [
        F.text("level", "Level"),
        F.text("handler", "Handled by"),
        F.num("maxDays", "Days before it must go up", { min: 1, max: 365 }),
      ]),
    ],
    build: (v) => ({
      dispute: {
        raisedBy: v.raisedBy,
        daysOpen: v.daysOpen,
        priorEscalations: v.priorEscalations,
        involvesAllegation: !!v.involvesAllegation,
        outcomeAtStake: v.outcomeAtStake,
      },
      policy: {
        allegationHandler: v.allegationHandler,
        levels: v.levels.map((l: any) => ({
          level: l.level,
          handler: l.handler,
          maxDays: l.maxDays,
        })),
      },
    }),
    summarise: (o: any) =>
      sum(`Send to ${o.level}, handled by ${o.handler}.`, o.overdue ? "warning" : "neutral", [
        ["Why", o.reason],
        ["Overdue", o.overdue ? "Yes" : "No"],
      ]),
    sample: () => ({
      raisedBy: "learner",
      outcomeAtStake: "competence",
      daysOpen: 5,
      priorEscalations: 0,
      allegationHandler: "Deputy principal",
      levels: [
        { level: "Programme coordinator", handler: "Coordinator", maxDays: 7 },
        { level: "Quality officer", handler: "QA officer", maxDays: 14 },
      ],
    }),
  },
  {
    code: "POE-VER-022",
    screen: "verification",
    group: "follow",
    title: "Internal verification report",
    personas: ["verifier", "admin"],
    purpose:
      "Turns the period’s verification work into a report: how much was sampled, how many decisions were upheld, findings by severity and action progress.",
    fields: [
      F.date("from", "Period starts"),
      F.date("to", "Period ends"),
      F.num("population", "Portfolios in the period", { min: 0 }),
      F.num("sampled", "Portfolios sampled", { min: 0 }),
      F.num("decisionsReviewed", "Decisions reviewed", { min: 0 }),
      F.num("decisionsUpheld", "Decisions upheld", { min: 0 }),
      F.num("disagreements", "Disagreements with the assessor", { min: 0 }),
      F.rows(
        "findings",
        "Findings",
        [F.pick("severity", "How serious", SEVERITY), F.text("category", "Kind of problem")],
        { required: false },
      ),
      F.rows(
        "actions",
        "Corrective actions",
        [
          F.pick("status", "Status", [
            ["open", "Open"],
            ["in_progress", "In progress"],
            ["completed", "Completed"],
            ["verified_closed", "Closed and checked"],
          ]),
        ],
        { required: false },
      ),
    ],
    build: (v) => ({
      period: { from: v.from, to: v.to },
      population: v.population,
      sampled: v.sampled,
      decisionsReviewed: v.decisionsReviewed,
      decisionsUpheld: v.decisionsUpheld,
      disagreements: v.disagreements,
      findings: (v.findings ?? []).map((f: any) => ({
        severity: f.severity,
        category: f.category,
      })),
      actions: (v.actions ?? []).map((a: any) => ({ status: a.status })),
    }),
    summarise: (o: any) =>
      sum(
        `${o.report.coverage}: ${o.report.sampledPct}% sampled. ${o.report.upholdRatePct}% of decisions upheld.`,
        "neutral",
        Object.entries(o.report.findingsBySeverity).map(
          ([k, c]: any) => [k, String(c)] as [string, string],
        ),
        list(
          "Most common problems",
          o.report.topCategories.map((c: any) => `${c.category} (${c.count})`),
        ),
      ),
    sample: (s) => ({
      from: s.inDays(-90),
      to: s.today,
      population: 40,
      sampled: 10,
      decisionsReviewed: 10,
      decisionsUpheld: 9,
      disagreements: 1,
      findings: [{ severity: "minor", category: "insufficient evidence" }],
    }),
  },
  {
    code: "POE-VER-026",
    screen: "verification",
    group: "follow",
    title: "Problems that keep coming back",
    personas: ["admin", "verifier"],
    purpose:
      "Finds assessors with the same kind of finding repeated at or above a threshold within a time window, and names the programmes involved.",
    fields: [
      F.num("threshold", "Repeats that count as a pattern", { min: 2, max: 50, initial: 3 }),
      F.num("windowDays", "Look back this many days", { min: 7, max: 1095, initial: 180 }),
      F.rows("findings", "Findings", [
        F.staff({ id: "assessorId", label: "Assessor" }),
        F.text("programmeId", "Programme"),
        F.text("category", "Kind of problem"),
        F.date("at", "Found on"),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      threshold: v.threshold,
      windowDays: v.windowDays,
      findings: v.findings.map((f: any) => ({
        assessorId: f.assessorId,
        programmeId: f.programmeId,
        category: f.category,
        at: f.at,
      })),
    }),
    summarise: (o: any[]) =>
      yesNo(
        o.length === 0,
        "No problem is repeating.",
        `${n(o.length, "repeating problem")} found.`,
        o.map(
          (r) =>
            [
              `${r.assessorId}: ${r.category}`,
              `${r.count} times in ${r.programmes.join(", ")}`,
            ] as [string, string],
        ),
      ),
    sample: (s) => ({
      threshold: 2,
      windowDays: 180,
      findings: [
        {
          assessorId: s.assessor,
          programmeId: "PRG-1",
          category: "unclear rationale",
          at: s.inDays(-20),
        },
        {
          assessorId: s.assessor,
          programmeId: "PRG-1",
          category: "unclear rationale",
          at: s.inDays(-10),
        },
      ],
    }),
  },
  {
    code: "POE-VER-030",
    screen: "verification",
    group: "follow",
    title: "Close a corrective action with evidence",
    personas: ["verifier", "admin"],
    purpose:
      "Closes a completed action only with evidence of what was done, a summary and a verifier who is not the person who did it.",
    fields: [
      F.text("actionId", "Action number"),
      F.staff({ id: "assigneeId", label: "Who did the action" }),
      F.pick("status", "Status of the action", [
        ["open", "Open"],
        ["in_progress", "In progress"],
        ["completed", "Completed"],
      ]),
      F.lines("evidenceRefs", "Evidence that it was done", {
        help: "Names or numbers of the documents or records.",
      }),
      F.area("summary", "Summary of what was done", { help: "At least 20 characters." }),
    ],
    build: (v, x) => ({
      action: { id: v.actionId, status: v.status, assigneeId: v.assigneeId, createdBy: x.actorId },
      closure: { evidenceRefs: v.evidenceRefs, summary: v.summary },
      independentVerifierId: x.actorId,
    }),
    summarise: (o: any) =>
      sum(`Action ${o.action.id} closed.`, "success", [
        ["Closed by", o.action.closedBy],
        ["Closed at", o.action.closedAt],
      ]),
    sample: (s) => ({
      actionId: "ACT-1",
      assigneeId: s.trainer,
      status: "completed",
      evidenceRefs: ["Photo log 12"],
      summary: "A second practical was recorded for both criteria and uploaded.",
    }),
  },
];

void ALL;
