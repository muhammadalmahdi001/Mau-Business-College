import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a42-acc-rules.ts";

test("tag scanner survives arrow functions in attributes", () => {
  const t = r.tags(`<div onClick={() => go(1)} className="x">hi</div><img src="a.png" />`, [
    "div",
    "img",
  ]);
  assert.equal(t.length, 2);
  assert.ok(t[0].attrs.includes("onClick"));
  assert.equal(t[1].selfClose, true);
});
test("ACC001 keyboard: clickable div needs role, tabIndex and key handler", () => {
  assert.equal(r.keyboardFindings("a.tsx", `<div onClick={() => x()}>go</div>`).length, 1);
  assert.equal(
    r.keyboardFindings(
      "a.tsx",
      `<div role="button" tabIndex={0} onKeyDown={k} onClick={() => x()}>go</div>`,
    ).length,
    0,
  );
  assert.equal(
    r.keyboardFindings("a.tsx", `<button tabIndex={3}>x</button>`)[0].rule,
    "tabindex-order",
  );
});
test("ACC002/003 semantics: icon-only buttons, heading skips, iframes", () => {
  const f = r
    .semanticFindings(
      "p.tsx",
      `<h1>a</h1><h3>b</h3><button><Icon/></button><button>Save</button><iframe src="x"></iframe>`,
      true,
    )
    .map((x) => x.rule)
    .sort();
  assert.deepEqual(f, ["button-name", "heading-skip", "iframe-title"]);
});
test("ACC004 alt text", () => {
  assert.equal(r.altFindings("a.tsx", `<img src="a" alt="" /><img src="b" />`).length, 1);
});
test("ACC005 labels: htmlFor, wrapping label, aria-label and bare inputs", () => {
  const src = `<label htmlFor="e">Email</label><input id="e" /><label>Name <input type="text" /></label><input aria-label="Search" /><input placeholder="Phone" /><input type="hidden" />`;
  const f = r.labelFindings("f.tsx", src);
  assert.equal(f.length, 1);
  assert.match(f[0].detail, /placeholder/);
});
test("ACC006 focus: outline removal needs a replacement", () => {
  assert.equal(r.focusFindings("a.css", `.x:focus { outline: none; }`).length, 1);
  assert.equal(
    r.focusFindings("a.css", `.x:focus { outline: none; box-shadow: 0 0 0 2px blue; }`).length,
    0,
  );
  assert.equal(r.focusFindings("a.tsx", `<input className="focus:outline-none" />`).length, 1);
  assert.equal(
    r.focusFindings("a.tsx", `<input className="focus:outline-none focus:ring-2" />`).length,
    0,
  );
});
test("ACC007 contrast ratios match WCAG reference pairs", () => {
  assert.equal(r.contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(r.contrastRatio("#fff", "#fff"), 1);
  assert.equal(r.contrastRatio("#767676", "#ffffff"), 4.54);
  assert.equal(r.contrastLevel(4.54), "AA");
  assert.equal(r.contrastLevel(4.4), "fail");
  assert.equal(r.contrastLevel(3.2, true), "AA");
  const c = r.checkPairs([{ name: "muted", fg: "#000000", bg: "#ffffff", alpha: 0.4 }]);
  assert.equal(c[0].passesAA, false);
  assert.equal(r.parseColour("rgb(255, 0, 0)")?.[0], 255);
  assert.equal(r.parseColour("nope"), null);
});
test("ACC012 text presentation limits and css variables", () => {
  assert.equal(r.textProblem({ letterSpacing: 0.5 }), "Letter spacing is 0 to 0.3 em.");
  assert.equal(r.textProblem({ maxLineChars: 20 })?.startsWith("Line length"), true);
  assert.equal(r.textProblem({ lineHeight: 1.6 }), null);
  assert.equal(
    r.meetsWcag1412({
      ...r.TEXT_DEFAULTS,
      letterSpacing: 0.12,
      wordSpacing: 0.16,
      paragraphSpacing: 2,
      lineHeight: 1.5,
    }),
    true,
  );
  const v = r.cssVars({ ...r.TEXT_DEFAULTS, maxLineChars: 70, fontFamily: "readable" });
  assert.equal(v["--a11y-max-line"], "70ch");
  assert.match(v["--a11y-font"], /Atkinson/);
});
test("ACC013 motion and autoplay", () => {
  assert.equal(r.motionFindings("a.css", `.x { animation: spin 1s; }`).length, 1);
  assert.equal(
    r.motionFindings(
      "a.css",
      `.x { animation: spin 1s; } @media (prefers-reduced-motion: reduce) { .x { animation: none } }`,
    ).length,
    0,
  );
  assert.equal(r.motionFindings("a.tsx", `<video autoPlay controls />`)[0].rule, "autoplay");
});
test("ACC008-010/022 captions, gaps and language selection", () => {
  const vtt = `WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello\n\n00:00:04.000 --> 00:00:09.000\nWorld`;
  assert.equal(r.captionCuesOk(vtt), true);
  assert.equal(r.parseCues(vtt).length, 2);
  assert.equal(r.captionQuality(vtt, 1).coveragePct, 15);
  assert.ok(r.captionQuality(vtt, 1).issues[0].includes("cover only"));
  assert.equal(
    r.captionQuality(`00:00:05.000 --> 00:00:02.000\nx`).issues[0],
    "cue 1 ends before it starts",
  );
  assert.equal(
    r.altProblem({ kind: "caption", body: "just words" }),
    "Captions need WebVTT or SRT timing lines (00:00:01.000 --> 00:00:04.000).",
  );
  assert.equal(r.altProblem({ kind: "transcript", body: "text" }), null);
  assert.equal(r.altProblem({ kind: "x", body: "a" })?.startsWith("Kinds"), true);
  const gaps = r.mediaGaps(
    [
      {
        id: "l1",
        title: "Intro",
        contentType: "video",
        hasMedia: true,
        alts: [
          { kind: "caption", language: "en", status: "published" },
          { kind: "transcript", language: "en", status: "draft" },
        ],
      },
    ],
    "en",
  );
  assert.deepEqual(gaps[0].missing, ["transcript", "audio_description"]);
  assert.deepEqual(gaps[0].inDraft, ["transcript"]);
  const pick = r.pickAlternatives(
    [
      { kind: "caption", language: "sw", status: "published" },
      { kind: "caption", language: "en", status: "published" },
    ],
    { captions: true, language: "sw" },
  );
  assert.equal(pick[0].language, "sw");
  assert.equal(
    r.imagesMissingAlt([
      { type: "image", alt: "" },
      { type: "image", alt: "Chart" },
      { type: "text" },
    ]),
    1,
  );
});
test("ACC011 document checklist scoring", () => {
  const all = Object.fromEntries(r.DOC_CHECKS.map((c) => [c.key, true]));
  assert.equal(r.docScore(all).verdict, "accessible");
  assert.equal(r.docScore(all).score, 100);
  const s = r.docScore({ ...all, scan: false, links: false });
  assert.equal(s.verdict, "blocked");
  assert.equal(s.issues[0].key, "scan");
});
test("ACC015/017/030 exam arrangements, alternatives and confidentiality", () => {
  assert.equal(
    r.arrangementProblem({ restBreakMinutes: 200 }),
    "Rest breaks total 0 to 120 minutes.",
  );
  assert.equal(r.examTiming(60, 15, 10).finishAfterMins, 85);
  assert.deepEqual(
    r.examChecklist({ reader: true, paperFormat: "large_print", assistiveTech: ["NVDA"] }, 15),
    [
      "Extra time 15 min",
      "Book a reader",
      "Prepare large print paper",
      "Check NVDA is installed and allowed",
    ],
  );
  assert.equal(
    r.altFormatProblem({ format: "oral", barrier: "visual", reason: "short" }),
    "Say in at least 10 characters why the standard format is a barrier.",
  );
  const row = { barrier: "visual", reason: "Low vision", extraMinutes: 15 };
  assert.equal(r.redactAccommodation("TRAINER", false, row).reason, null);
  assert.equal(r.redactAccommodation("TRAINER", false, row).extraMinutes, 15);
  assert.equal(r.redactAccommodation("COUNSELLOR", false, row).reason, "Low vision");
  assert.equal(r.redactAccommodation("STUDENT", true, row).reason, "Low vision");
});
test("ACC019/021 issues: triage, due dates, flow, remediation summary", () => {
  assert.equal(
    r.triage({ category: "keyboard", description: "Cannot submit the assignment with keyboard" }),
    "critical",
  );
  assert.equal(r.triage({ category: "contrast", description: "grey text is faint" }), "medium");
  assert.equal(r.issueMove("open", "fixed"), false);
  assert.equal(r.issueMove("triaged", "fixed"), true);
  const now = new Date("2026-11-08T00:00:00Z");
  assert.equal(r.remediationDue("high", now).toISOString().slice(0, 10), "2026-11-15");
  const s = r.remediationSummary(
    [
      {
        status: "verified",
        dueAt: null,
        createdAt: new Date("2026-11-01T00:00:00Z"),
        verifiedAt: new Date("2026-11-05T00:00:00Z"),
      },
      { status: "open", dueAt: new Date("2026-11-01T00:00:00Z"), createdAt: now, verifiedAt: null },
    ],
    now,
  );
  assert.equal(s.overdue, 1);
  assert.equal(s.verifiedPct, 50);
  assert.equal(s.avgDaysToVerify, 4);
});
test("ACC025/026 AT coverage and conformance verdict", () => {
  const now = new Date("2026-11-08T00:00:00Z");
  const cov = r.atCoverage(
    [
      {
        tool: "NVDA",
        platform: "Windows + Firefox",
        page: "Sign in",
        outcome: "pass",
        testedAt: new Date("2026-10-30T00:00:00Z"),
      },
    ],
    now,
  );
  assert.equal(cov.matrix[0].stale, false);
  assert.equal(cov.untestedCombinations, 5);
  assert.ok(cov.matrix[0].corePagesNotTested.includes("Quiz attempt"));
  assert.equal(
    r
      .atProblem({ tool: "Foo", platform: "x", page: "y", task: "z", outcome: "pass" })
      ?.startsWith("Tools"),
    true,
  );
  assert.equal(
    r.conformanceVerdict([
      { id: "1", result: "pass" },
      { id: "2", result: "manual" },
    ]).verdict,
    "partial",
  );
  assert.equal(r.conformanceVerdict([{ id: "1", result: "fail" }]).verdict, "does-not-conform");
  assert.equal(r.conformanceVerdict([{ id: "1", result: "pass" }]).verdict, "conforms");
});
test("ACC014/024/027/028/029 source rules", () => {
  assert.equal(
    r.authFindings("Login.tsx", `<input type="password" onPaste={(e) => e.preventDefault()} />`)
      .length,
    2,
  );
  assert.equal(
    r.mobileFindings(
      "index.html",
      `<meta name="viewport" content="width=device-width, user-scalable=no">`,
    )[0].rule,
    "zoom-blocked",
  );
  assert.equal(r.mediaFindings("m.tsx", `<video src="a.mp4"></video>`).length, 2);
  assert.equal(
    r.mediaFindings("m.tsx", `<video src="a.mp4" controls><track kind="captions" /></video>`)
      .length,
    0,
  );
  assert.equal(r.tableFindings("t.tsx", `<table><tr><td>1</td></tr></table>`).length, 1);
  assert.equal(
    r.tableFindings("t.tsx", `<table><thead><tr><th scope="col">A</th></tr></thead></table>`)
      .length,
    0,
  );
  assert.equal(
    r.notificationFindings("NotificationBell.tsx", `<div>3 new</div>`)[0].rule,
    "live-region",
  );
  assert.equal(
    r.notificationFindings("NotificationBell.tsx", `<div role="status">3 new</div>`).length,
    0,
  );
});
