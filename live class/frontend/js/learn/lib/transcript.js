// WebVTT transcripts: parse, search, group into paragraphs, find the cue that is playing, write back out.
import { fmtStamp } from './time.js';

const TIME = /(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})/;

const toSec = m => (m[1] ? +m[1] : 0) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;

export function parseVtt(text) {
  const cues = [];
  const blocks = String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.length);
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->').map(s => TIME.exec(s.trim()));
    if (!a || !b) continue;
    const body = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (body) cues.push({ start: toSec(a), end: toSec(b), text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

const stamp = s => {
  const ms = Math.round((s % 1) * 1000);
  const whole = Math.floor(s);
  const h = String(Math.floor(whole / 3600)).padStart(2, '0');
  const m = String(Math.floor((whole % 3600) / 60)).padStart(2, '0');
  const sec = String(whole % 60).padStart(2, '0');
  return `${h}:${m}:${sec}.${String(ms).padStart(3, '0')}`;
};

export const toVtt = cues =>
  'WEBVTT\n\n' +
  cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}`).join('\n\n') +
  '\n';

// Binary search for the cue playing at time t. Returns its index or -1 when there is a gap.
export function activeCue(cues, t) {
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

// Cues that contain every word of the query, with the character ranges to highlight.
export function searchCues(cues, query) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  cues.forEach((c, index) => {
    const low = c.text.toLowerCase();
    if (!words.every(w => low.includes(w))) return;
    const ranges = [];
    for (const w of words) {
      let from = 0;
      for (;;) {
        const i = low.indexOf(w, from);
        if (i < 0) break;
        ranges.push([i, i + w.length]);
        from = i + w.length;
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    out.push({ index, start: c.start, text: c.text, ranges: merged });
  });
  return out;
}

// Split text into [{ text, hit }] parts using the ranges from searchCues.
export function highlightParts(text, ranges) {
  const parts = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a > at) parts.push({ text: text.slice(at, a), hit: false });
    parts.push({ text: text.slice(a, b), hit: true });
    at = b;
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false });
  return parts;
}

// Group cues into readable paragraphs: a new paragraph starts after a pause or when one gets long.
export function groupCues(cues, { gapSec = 4, maxChars = 420 } = {}) {
  const paras = [];
  let cur = null;
  cues.forEach((c, index) => {
    if (!cur || c.start - cur.end > gapSec || cur.text.length + c.text.length > maxChars) {
      cur = { start: c.start, end: c.end, text: c.text, first: index, last: index };
      paras.push(cur);
    } else {
      cur.text += ' ' + c.text;
      cur.end = c.end;
      cur.last = index;
    }
  });
  return paras.map(p => ({ ...p, label: fmtStamp(p.start) }));
}

export const transcriptToText = cues =>
  groupCues(cues)
    .map(p => `[${p.label}] ${p.text}`)
    .join('\n\n');

// Turn stored caption lines ({ text, tRel } in seconds from the class start) into cues for a recording.
// `offsetSec` is how much later the recording started than the class; a line ends when the next begins, or after `tail` seconds.
export function cuesFromLines(lines, { offsetSec = 0, tail = 4, maxLen = 8 } = {}) {
  const sorted = [...lines].sort((a, b) => a.tRel - b.tRel);
  const cues = [];
  sorted.forEach((l, i) => {
    const start = l.tRel - offsetSec;
    const next = sorted[i + 1] ? sorted[i + 1].tRel - offsetSec : start + tail;
    const end = Math.min(next, start + maxLen);
    if (end <= 0 || !String(l.text).trim()) return;
    cues.push({
      start: Math.max(0, start),
      end: Math.max(end, Math.max(0, start) + 0.5),
      text: String(l.text).trim(),
    });
  });
  return cues;
}
