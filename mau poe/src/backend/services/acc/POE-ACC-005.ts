import { defineService } from "../../core/service";

export interface CaptionCue {
  index: number;
  startSec: number;
  endSec: number;
  lines: string[];
}
export interface CaptionOutput {
  valid: boolean;
  problems: string[];
  cues: number;
  totalSpeechWords: number;
  wordsPerMinute: number | null;
  coverageEndSec: number | null;
}

const TS = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
const toSec = (t: string): number | null => {
  const m = TS.exec(t.trim());
  return m ? (m[1] ? +m[1] * 3600 : 0) + +m[2] * 60 + +m[3] + +m[4] / 1000 : null;
};

/** Validates a WebVTT caption track: header, well-formed non-overlapping timings, readable line length and speed, and coverage of the media duration. */
export default defineService<
  {
    vtt: string;
    maxCharsPerLine?: number;
    maxLinesPerCue?: number;
    maxWordsPerMinute?: number;
    mediaDurationSec?: number;
  },
  CaptionOutput
>(
  {
    code: "POE-ACC-005",
    name: "Support captions and transcripts for media",
    roles: ["trainer", "internal_assessor", "student", "system_admin"],
  },
  ({
    vtt,
    maxCharsPerLine = 42,
    maxLinesPerCue = 2,
    maxWordsPerMinute = 200,
    mediaDurationSec,
  }) => {
    const problems: string[] = [];
    const text = vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    if (!/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(text))
      return {
        valid: false,
        problems: ["the file must start with WEBVTT"],
        cues: 0,
        totalSpeechWords: 0,
        wordsPerMinute: null,
        coverageEndSec: null,
      };
    const blocks = text
      .split(/\n{2,}/)
      .slice(1)
      .map((b) => b.split("\n").filter((l) => l !== ""))
      .filter((b) => b.length);
    const cues: CaptionCue[] = [];
    let words = 0;
    blocks.forEach((b) => {
      if (/^(NOTE|STYLE|REGION)\b/.test(b[0])) return;
      const ti = b.findIndex((l) => l.includes("-->"));
      if (ti === -1) {
        problems.push(`block "${b[0].slice(0, 20)}" has no timing line`);
        return;
      }
      const [a, rest] = b[ti].split("-->");
      const s = toSec(a),
        e = toSec((rest ?? "").trim().split(/\s+/)[0] ?? "");
      const n = cues.length + 1;
      if (s === null || e === null) {
        problems.push(`cue ${n}: timing is not valid WebVTT (hh:mm:ss.mmm)`);
        return;
      }
      if (e <= s) problems.push(`cue ${n}: ends at or before it starts`);
      const lines = b.slice(ti + 1);
      if (lines.length === 0) problems.push(`cue ${n}: no caption text`);
      if (lines.length > maxLinesPerCue)
        problems.push(`cue ${n}: ${lines.length} lines; limit is ${maxLinesPerCue}`);
      lines
        .filter((l) => l.length > maxCharsPerLine)
        .forEach(() =>
          problems.push(`cue ${n}: a line is longer than ${maxCharsPerLine} characters`),
        );
      const w = lines.join(" ").split(/\s+/).filter(Boolean).length;
      words += w;
      if (e > s && w / ((e - s) / 60) > maxWordsPerMinute)
        problems.push(`cue ${n}: reads faster than ${maxWordsPerMinute} words per minute`);
      cues.push({ index: n, startSec: s, endSec: e, lines });
    });
    cues.forEach((c, i) => {
      if (i > 0 && c.startSec < cues[i - 1].endSec)
        problems.push(`cue ${c.index}: overlaps cue ${cues[i - 1].index}`);
    });
    if (cues.length === 0) problems.push("no cues found");
    const end = cues.length ? Math.max(...cues.map((c) => c.endSec)) : null;
    if (mediaDurationSec !== undefined && end !== null && end > mediaDurationSec + 1)
      problems.push(`captions run to ${end}s but the media is ${mediaDurationSec}s`);
    const spoken = cues.reduce((a, c) => a + (c.endSec - c.startSec), 0);
    return {
      valid: problems.length === 0,
      problems,
      cues: cues.length,
      totalSpeechWords: words,
      wordsPerMinute: spoken > 0 ? Math.round(words / (spoken / 60)) : null,
      coverageEndSec: end,
    };
  },
);
