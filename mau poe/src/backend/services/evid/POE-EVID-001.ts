import { asRole, defineService } from "../../core/service";
import { probeImage, probeMp4, probePdf, probeWav, probeZip, sniff } from "../../core/media";
import { runUpload, type KindVerdict, type UploadInput, type UploadResult } from "./pipeline";
import evid002 from "./POE-EVID-002";
import evid003 from "./POE-EVID-003";
import evid004 from "./POE-EVID-004";
import evid005 from "./POE-EVID-005";
import evid006 from "./POE-EVID-006";

export interface Declared {
  showsLearnerPerforming?: boolean;
  recordedOn?: string;
  speakers?: Array<{
    label: string;
    role: "learner" | "assessor" | "customer" | "other";
    consentRecorded: boolean;
  }>;
  expectedColumns?: Array<{ name: string; type: "number" | "text" | "date" }>;
  declaredDurationSec?: number;
  expectedSteps?: number;
}
const LIMITS = {
  video: { maxDurationSec: 900, minDurationSec: 10, maxBytes: 200 * 1024 * 1024 },
  source: { maxFiles: 500, maxTotalBytes: 500 * 1024 * 1024, maxRatio: 100 },
};

/**
 * One entry point for all evidence uploads. It sniffs what the file really is (never trusting the extension), reads its
 * header/boxes to get real dimensions, durations, page counts and archive listings, and then applies the kind's own rule
 * service: photographs (POE-EVID-002), video (003), audio (004), spreadsheets/structured data (005), source and work-product
 * archives (006); everything else is a document (001). Passing files are scanned and stored encrypted by POE-SEC-012.
 */
export function kindRules(
  input: UploadInput & Declared,
  ctx: Parameters<typeof asRole>[0],
): KindVerdict & { kind: string } {
  const bytes = input.bytes;
  const k = sniff(bytes);
  const problems: string[] = [];
  const warnings: string[] = [];
  const metadata: Record<string, unknown> = { detected: k };
  const c = asRole(ctx, "trainer");
  const now = input.collectedAt ?? ctx.now().toISOString();
  if (k === "png" || k === "jpeg" || k === "gif" || k === "webp") {
    const info = probeImage(bytes);
    if (!info) {
      problems.push("the image could not be read (damaged, or an unsupported format)");
      return { kind: "image", problems, warnings, metadata };
    }
    Object.assign(metadata, { width: info.width, height: info.height, hasGps: info.hasGps });
    const r = evid002.execute(
      {
        images: [
          {
            id: "upload",
            capturedAt: now,
            mime:
              info.kind === "png" ? "image/png" : info.kind === "jpeg" ? "image/jpeg" : "image/gif",
            widthPx: info.width,
            heightPx: info.height,
            altText: input.altText,
            sequenceNo: 1,
          },
        ],
        expectedSteps: undefined,
      },
      c,
    ) as { problems: string[] };
    problems.push(...r.problems.map((x) => x.replace(/^upload: /, "")));
    if (info.hasGps)
      warnings.push(
        "photo contains GPS location data; check you are happy to share where it was taken",
      );
    return { kind: "image", problems, warnings, metadata };
  }
  if (k === "mp4") {
    const m = probeMp4(bytes);
    if (!m || m.durationSec === null) {
      problems.push("the video could not be read (no duration found)");
      return { kind: "video", problems, warnings, metadata };
    }
    Object.assign(metadata, {
      durationSec: Math.round(m.durationSec * 10) / 10,
      hasAudio: m.hasAudio,
      width: m.width,
      height: m.height,
    });
    const r = evid003.execute(
      {
        video: {
          mime: "video/mp4",
          durationSec: m.durationSec,
          sizeBytes: bytes.length,
          hasAudio: m.hasAudio,
          captionsProvided: !!input.captionsVtt?.trim(),
          transcriptProvided: !!input.transcript?.trim(),
          showsLearnerPerforming: input.showsLearnerPerforming ?? false,
          recordedOn: input.collectedAt ?? now,
        },
        rules: LIMITS.video,
      },
      c,
    ) as { problems: string[] };
    problems.push(...r.problems);
    if (!m.hasVideo) problems.push("the file has no video track");
    return { kind: "video", problems, warnings, metadata };
  }
  if (k === "wav" || k === "mp3" || k === "ogg") {
    const w = k === "wav" ? probeWav(bytes) : null;
    const dur = w?.durationSec ?? input.declaredDurationSec;
    if (dur === undefined) {
      problems.push(
        `${k.toUpperCase()} length cannot be read automatically; enter the recording length`,
      );
      return { kind: "audio", problems, warnings, metadata };
    }
    if (!w) warnings.push("recording length was entered by the uploader, not measured");
    Object.assign(metadata, { durationSec: Math.round(dur * 10) / 10, measured: !!w });
    const r = evid004.execute(
      {
        audio: {
          mime: k === "wav" ? "audio/wav" : "audio/mpeg",
          durationSec: dur,
          sizeBytes: bytes.length,
          transcript: input.transcript,
          speakers: input.speakers ?? [],
          recordedOn: input.collectedAt ?? now,
        },
      },
      c,
    ) as { problems: string[]; transcriptWordsPerMinute: number | null };
    problems.push(...r.problems);
    metadata.transcriptWordsPerMinute = r.transcriptWordsPerMinute;
    return { kind: "audio", problems, warnings, metadata };
  }
  if (k === "zip") {
    const z = probeZip(bytes);
    if (!z) {
      problems.push("the archive could not be read");
      return { kind: "source", problems, warnings, metadata };
    }
    Object.assign(metadata, {
      entries: z.entries.length,
      uncompressedBytes: z.totalUncompressed,
      ooxml: z.isOoxml,
    });
    if (z.isOoxml) {
      const names = z.entries.map((e) => e.name.toLowerCase());
      const sheet = names.some((n) => n.startsWith("xl/"));
      if (z.hasMacros) problems.push("macro-enabled files are not accepted");
      if (z.hasExternalLinks) warnings.push("workbook links to other files");
      metadata.format = sheet
        ? "xlsx"
        : names.some((n) => n.startsWith("word/"))
          ? "docx"
          : names.some((n) => n.startsWith("ppt/"))
            ? "pptx"
            : "ooxml";
      return { kind: sheet ? "spreadsheet" : "document", problems, warnings, metadata };
    }
    const r = evid006.execute(
      {
        entries: z.entries.map((e) => ({
          path: e.name,
          sizeBytes: e.uncompressed,
          compressedBytes: e.compressed,
        })),
        limits: LIMITS.source,
      },
      c,
    ) as { problems: string[] };
    problems.push(...r.problems);
    const secrets = z.entries
      .filter((e) => /(^|\/)(\.env|id_rsa|id_ed25519|credentials|\.npmrc|\.pypirc)$/i.test(e.name))
      .map((e) => e.name);
    if (secrets.length)
      problems.push(`remove files that look like secrets before uploading: ${secrets.join(", ")}`);
    return { kind: "source", problems, warnings, metadata };
  }
  if (k === "text" && /\.csv$/i.test(input.filename)) {
    const text = Buffer.from(bytes).toString("utf8");
    if (!input.expectedColumns?.length) {
      warnings.push("no column definition supplied; structure was not checked");
      metadata.rows = text.split(/\r?\n/).filter(Boolean).length - 1;
      return { kind: "spreadsheet", problems, warnings, metadata };
    }
    const r = evid005.execute({ csv: text, expectedColumns: input.expectedColumns }, c) as {
      problems: string[];
      rowCount: number;
      formulaLikeCells: number;
    };
    problems.push(...r.problems);
    Object.assign(metadata, { rows: r.rowCount, formulaLikeCells: r.formulaLikeCells });
    if (r.formulaLikeCells)
      warnings.push(
        `${r.formulaLikeCells} cell(s) start with = + - or @ (they could run as formulas if opened in a spreadsheet)`,
      );
    return { kind: "spreadsheet", problems, warnings, metadata };
  }
  if (k === "pdf") {
    const p = probePdf(bytes)!;
    Object.assign(metadata, { pages: p.pages });
    if (p.encrypted) problems.push("the PDF is password-protected; assessors could not open it");
    if (p.pages === 0) problems.push("the PDF has no readable pages");
    return { kind: "document", problems, warnings, metadata };
  }
  if (k === "text") {
    metadata.characters = bytes.length;
    return { kind: "document", problems, warnings, metadata };
  }
  problems.push(`this kind of file (${k}) is not accepted as evidence`);
  return { kind: "document", problems, warnings, metadata };
}

export default defineService<UploadInput & Declared, UploadResult & { kind: string }>(
  {
    code: "POE-EVID-001",
    name: "Upload documents as evidence",
    roles: ["student", "trainer", "attachment_supervisor", "employer_rep", "system_admin"],
  },
  async (input, ctx) => {
    let kind = "document";
    const res = await runUpload("document", input, ctx, (i) => {
      const v = kindRules(i, ctx);
      kind = v.kind;
      return v;
    });
    return { ...res, kind };
  },
);
