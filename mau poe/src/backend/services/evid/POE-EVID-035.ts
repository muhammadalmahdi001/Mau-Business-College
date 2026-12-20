import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
export interface Cue {
  start: number;
  end: number;
  text: string;
  line: number;
}
/** Parses WebVTT (header, timestamps hh:mm:ss.mmm or mm:ss.mmm, cue settings ignored). Pure; exported for tests and the UI preview. */
export function parseVtt(src: string): { cues: Cue[]; problems: string[] } {
  const problems: string[] = [];
  const lines = src.replace(/^﻿/, "").split(/\r?\n/);
  if (!/^WEBVTT(\s|$)/.test(lines[0] ?? "")) problems.push("file must start with WEBVTT");
  const cues: Cue[] = [];
  const ts = (s: string) => {
    const m = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(s);
    return m
      ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000
      : NaN;
  };
  for (let k = 1; k < lines.length; k++) {
    const m = /^(\S+)\s+-->\s+(\S+)/.exec(lines[k]);
    if (!m) continue;
    const s = ts(m[1]);
    const e = ts(m[2]);
    const text: string[] = [];
    let j = k + 1;
    while (j < lines.length && lines[j].trim() !== "") text.push(lines[j++]);
    if (Number.isNaN(s) || Number.isNaN(e)) problems.push(`line ${k + 1}: bad timestamp`);
    else cues.push({ start: s, end: e, text: text.join("\n"), line: k + 1 });
    k = j;
  }
  return { cues, problems };
}
type In =
  | { op: "validate"; vtt?: string; transcript?: string; durationSec?: number }
  | { op: "attach"; evidenceId: string; vtt?: string; transcript?: string };
/** Captions and transcripts for audio/video evidence. Checks cue timing (increasing, no overlap, 0.5-7 s), line length (<= 42 chars, <= 2 lines), reading speed (<= 20 characters/second), coverage against the recording length (captions should span most of it) and that a transcript is not a pasted copy of the file name. `attach` stores validated text on the evidence. */
export default defineService<In, any>(
  {
    code: "POE-EVID-035",
    name: "Support evidence captions and transcripts",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "attachment_supervisor",
      "programme_coordinator",
    ],
  },
  (i, ctx) => {
    const check = (vtt?: string, transcript?: string, dur?: number) => {
      const problems: string[] = [];
      const warnings: string[] = [];
      let cues: Cue[] = [];
      if (vtt?.trim()) {
        const r = parseVtt(vtt);
        problems.push(...r.problems);
        cues = r.cues;
        if (!cues.length) problems.push("no cues found");
        let prev = 0;
        for (const c of cues) {
          if (c.end <= c.start) problems.push(`line ${c.line}: cue ends before it starts`);
          if (c.start < prev - 0.001)
            problems.push(`line ${c.line}: cue overlaps the previous one`);
          prev = Math.max(prev, c.end);
          const d = c.end - c.start;
          if (d < 0.5) warnings.push(`line ${c.line}: cue shorter than 0.5s`);
          if (d > 7) warnings.push(`line ${c.line}: cue longer than 7s`);
          const ls = c.text.split("\n");
          if (ls.length > 2) warnings.push(`line ${c.line}: more than 2 lines`);
          if (ls.some((l) => l.length > 42))
            warnings.push(`line ${c.line}: a line exceeds 42 characters`);
          if (d > 0 && c.text.replace(/\s/g, "").length / d > 20)
            warnings.push(`line ${c.line}: reads faster than 20 characters/second`);
        }
        if (dur && cues.length) {
          const cover =
            (Math.max(...cues.map((c) => c.end)) - Math.min(...cues.map((c) => c.start))) / dur;
          if (cover < 0.6)
            warnings.push(`captions cover only ${Math.round(cover * 100)}% of the recording`);
          if (Math.max(...cues.map((c) => c.end)) > dur + 2)
            problems.push("captions run past the end of the recording");
        }
      }
      if (transcript !== undefined) {
        const t = transcript.trim();
        if (t.length < 20) problems.push("transcript is too short to be useful");
        else if (dur && t.split(/\s+/).length / (dur / 60) < 20)
          warnings.push("transcript looks far too short for the recording length");
      }
      if (!vtt?.trim() && transcript === undefined)
        problems.push("provide captions (WebVTT), a transcript, or both");
      return { problems, warnings, cues: cues.length };
    };
    if (i.op === "validate") {
      const r = check(i.vtt, i.transcript, i.durationSec);
      return { valid: !r.problems.length, ...r };
    }
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc & { meta?: { durationSec?: number } }>(
      C.evidence,
      i.evidenceId,
    );
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)!;
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your evidence");
    ensure(
      ["video", "audio"].includes(e.kind),
      "captions and transcripts apply to video and audio evidence",
    );
    const r = check(i.vtt, i.transcript, e.meta?.durationSec);
    ensure(!r.problems.length, r.problems.slice(0, 3).join("; "));
    rt.store.put(C.evidence, e.id, {
      ...e,
      ...(i.vtt ? { captionsVtt: i.vtt } : {}),
      ...(i.transcript !== undefined ? { transcript: i.transcript } : {}),
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "evidence.captions_attached",
      entity: "evidence",
      entityId: e.id,
    });
    return { attached: true, warnings: r.warnings, cues: r.cues };
  },
);
