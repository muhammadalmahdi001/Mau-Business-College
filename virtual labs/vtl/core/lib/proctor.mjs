// Exam-integrity evidence from browser events: explainable rule scoring (never an automatic penalty - a human reviews).
export const EVENT_TYPES = new Set([
  "hb",
  "blur",
  "focus",
  "hidden",
  "visible",
  "fs-enter",
  "fs-exit",
  "paste",
  "copy",
  "cut",
  "ctx",
  "devtools",
  "resize",
  "input",
  "cam",
  "cam-denied",
  "cam-lost",
]);
const cap = (v, m) => Math.min(v, m),
  mm = (ms) =>
    `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
export function scoreSession(events, { durationMs, endedMs = null, camRequired = false } = {}) {
  const ev = [...events].sort((a, b) => a.ms - b.ms),
    flags = [],
    parts = {},
    add = (rule, pts, at, why) => {
      parts[rule] = (parts[rule] || 0) + pts;
      flags.push({ rule, points: pts, at: mm(at), atMs: at, why });
    };
  // 1. time away from the exam window
  let awayStart = null,
    awayTotal = 0,
    awayEpisodes = 0,
    pts = 0;
  const closeAway = (end) => {
    const d = end - awayStart;
    awayTotal += d;
    awayEpisodes++;
    const p = d > 30000 ? 10 : d > 3000 ? 3 : 0;
    if (p && pts < 45) {
      const q = cap(p, 45 - pts);
      pts += q;
      add("away", q, awayStart, `left the exam window for ${(d / 1000).toFixed(0)} s`);
    }
    awayStart = null;
  };
  for (const e of ev) {
    if ((e.t === "blur" || e.t === "hidden") && awayStart === null) awayStart = e.ms;
    else if ((e.t === "focus" || e.t === "visible") && awayStart !== null) closeAway(e.ms);
  }
  if (awayStart !== null) closeAway(endedMs ?? durationMs ?? awayStart);
  if (awayTotal > 180000) {
    const q = cap(30, 45 - Math.min(pts, 45)) || 0;
    if (q) add("away", q, 0, `${Math.round(awayTotal / 1000)} s away in total`);
  } else if (awayTotal > 60000) {
    const q = cap(15, 45 - Math.min(pts, 45)) || 0;
    if (q) add("away", q, 0, `${Math.round(awayTotal / 1000)} s away in total`);
  }
  const count = (t) => ev.filter((e) => e.t === t),
    fs = count("fs-exit");
  fs.slice(0, 4).forEach((e) => add("fullscreen", 5, e.ms, "left full-screen mode"));
  let pp = 0;
  for (const e of count("paste")) {
    if ((e.d?.len ?? 0) > 40 && pp < 24) {
      pp += 8;
      add("paste", 8, e.ms, `pasted ${e.d.len} characters`);
    }
  }
  let cc = 0;
  for (const e of [...count("copy"), ...count("cut")].sort((a, b) => a.ms - b.ms))
    if (cc < 6) {
      cc += 2;
      add("copy", 2, e.ms, `${e.t} used`);
    }
  count("ctx")
    .slice(0, 5)
    .forEach((e) => add("contextmenu", 1, e.ms, "right-click menu opened"));
  let dv = 0;
  for (const e of count("devtools"))
    if (e.d?.open && dv < 40) {
      const p = dv === 0 ? 25 : 5;
      dv += p;
      add("devtools", p, e.ms, "browser developer tools appear to be open");
    }
  let bursts = 0;
  for (const e of count("input"))
    if ((e.d?.chars ?? 0) >= 60 && (e.d?.ms ?? 1e9) <= 1500 && bursts < 30) {
      bursts += 10;
      add(
        "typing-burst",
        10,
        e.ms,
        `${e.d.chars} characters in ${(e.d.ms / 1000).toFixed(1)} s (faster than typing: likely paste or auto-typing)`,
      );
    }
  const cam = ev.filter((e) => e.t === "cam");
  let noFace = null,
    multi = false,
    dark = null,
    camPts = 0;
  const flush = (rule, start, end, pts2, why) => {
    if (camPts + pts2 <= 70) {
      camPts += pts2;
      add(rule, pts2, start, why(((end - start) / 1000).toFixed(0)));
    }
  };
  cam.forEach((e, k) => {
    const faces = e.d?.faces ?? 1,
      last = k === cam.length - 1;
    if (faces === 0) {
      if (noFace === null) noFace = e.ms;
    } else {
      if (noFace !== null && e.ms - noFace > 15000)
        flush("face-absent", noFace, e.ms, 10, (s) => `no face in view for ${s} s`);
      noFace = null;
    }
    if (last && noFace !== null && (endedMs ?? e.ms) - noFace > 15000)
      flush(
        "face-absent",
        noFace,
        endedMs ?? e.ms,
        10,
        (s) => `no face in view for ${s} s at the end`,
      );
    if (faces >= 2 && !multi) {
      multi = true;
      flush("multiple-faces", e.ms, e.ms, 20, () => `${faces} faces in view`);
    }
    if (faces < 2) multi = false;
    if ((e.d?.brightness ?? 1) < 0.08) {
      if (dark === null) dark = e.ms;
    } else {
      if (dark !== null && e.ms - dark > 15000)
        flush(
          "camera-covered",
          dark,
          e.ms,
          5,
          (s) => `image almost black for ${s} s (lens covered or lights off)`,
        );
      dark = null;
    }
  });
  if (camRequired && count("cam-denied").length)
    add(
      "camera-denied",
      15,
      count("cam-denied")[0].ms,
      "camera access was refused although the exam requires it",
    );
  count("cam-lost")
    .slice(0, 1)
    .forEach((e) => add("camera-lost", 10, e.ms, "camera stream stopped during the exam"));
  const hb = ev.filter((e) => e.t === "hb").map((e) => e.ms);
  let silent = 0;
  const edges = [0, ...hb, endedMs ?? hb.at(-1) ?? 0];
  for (let k = 1; k < edges.length; k++) {
    const g = edges[k] - edges[k - 1];
    if (g > 30000 && silent < 25) {
      const p = Math.min(25 - silent, 5 * Math.floor(g / 30000));
      silent += p;
      add(
        "client-silent",
        p,
        edges[k - 1],
        `no signal from the exam page for ${Math.round(g / 1000)} s (page frozen, offline or tampered)`,
      );
    }
  }
  flags.sort((a, b) => a.atMs - b.atMs);
  const total = Math.min(
      100,
      Object.values(parts).reduce((a, b) => a + b, 0),
    ),
    verdict =
      total >= 50
        ? "LIKELY VIOLATION: reviewer must confirm"
        : total >= 20
          ? "REVIEW RECOMMENDED"
          : "NO CONCERN";
  return {
    riskScore: total,
    verdict,
    byRule: parts,
    flags,
    awaySeconds: Math.round(awayTotal / 1000),
    awayEpisodes,
    events: ev.length,
    falsePositiveNotes: [
      "Notifications, a dropped network connection or a laptop sleeping can look like leaving the exam window.",
      "Face detection fails with poor light, headscarves, glasses glare or a low-quality camera.",
      "Scores are evidence to guide a human reviewer, never a decision: no mark may be changed on the score alone.",
    ],
  };
}
