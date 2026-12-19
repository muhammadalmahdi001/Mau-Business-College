import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a36-lib-rules.ts";

const now = new Date("2026-12-20T09:00:00Z");
const DAY = 86_400_000;
test("LIB012/013: identifiers and dates", () => {
  assert.deepEqual(
    R.identifierProblems({ isbn: "9780198506119", doi: "10.1000/xyz123", handle: "20.500/12345" }),
    [],
  );
  assert.match(R.identifierProblems({ isbn: "9780198506118" })[0], /check digit/);
  assert.match(R.identifierProblems({ doi: "doi-ish" })[0], /DOI/);
  assert.match(R.identifierProblems({ handle: "x" })[0], /handle/);
  assert.equal(R.isValidDoi("https://doi.org/10.1000/abc"), true);
  assert.equal(R.normaliseHandle("https://hdl.handle.net/20.500/1"), "20.500/1");
  assert.deepEqual(R.canonicalIds({ isbn: "978-0-19-850611-9", doi: "DOI: 10.1000/ABC" }), {
    isbn: "9780198506119",
    doi: "10.1000/abc",
    handle: null,
  });
  assert.equal(R.resolverLinks({ doi: "10.1000/abc" }).doi, "https://doi.org/10.1000/abc");
  assert.equal(R.editionProblem("2nd", "2019-05", now), null);
  assert.match(R.editionProblem(null, "May 2019", now)!, /YYYY/);
  assert.match(R.editionProblem(null, "2030-01-01", now)!, /future/);
  assert.match(R.editionProblem(null, "1200", now)!, /before 1400/);
  assert.match(R.editionProblem("x".repeat(41), null, now)!, /40/);
  assert.equal(R.parsePublicationDate("2019-02-30"), null);
  assert.equal(R.parsePublicationDate("2019")!.getUTCMonth(), 0);
});
test("LIB015: citation style choice", () => {
  const cfg = [
    { scope: "college", scopeId: null, style: "harvard" },
    { scope: "course", scopeId: "c1", style: "mla" },
  ];
  assert.equal(R.pickStyle(cfg, "c1"), "mla");
  assert.equal(R.pickStyle(cfg, "c2"), "harvard");
  assert.equal(R.pickStyle([], null), "apa");
  assert.match(R.styleProblem("chicago")!, /one of/);
  assert.equal(R.styleProblem("apa"), null);
});
test("LIB021/022/044/023: lists, completion, progress", () => {
  assert.match(R.listItemProblem({ priority: "must" })!, /Priority/);
  assert.match(R.listItemProblem({ priority: "required", weekNo: 60 })!, /Week/);
  assert.equal(R.listItemProblem({ priority: "required", weekNo: 3 }), null);
  assert.match(R.publishProblem([])!, /at least one/);
  assert.match(R.publishProblem([{ priority: "further" }])!, /required/);
  assert.equal(R.publishProblem([{ priority: "required" }]), null);
  assert.deepEqual(
    R.orderItems([
      { priority: "further", weekNo: 1, position: 0 },
      { priority: "required", weekNo: 5, position: 1 },
      { priority: "required", weekNo: 2, position: 2 },
    ]).map((i) => i.weekNo),
    [2, 5, 1],
  );
  const items = [
    { resourceId: "a", priority: "required", weekNo: 1 },
    { resourceId: "b", priority: "required", weekNo: 3 },
    { resourceId: "c", priority: "further", weekNo: null },
  ];
  const p = new Map([
    ["a", 100],
    ["c", 40],
  ]);
  const s = R.completionSummary(items, p);
  assert.equal(s.done, 1);
  assert.equal(s.requiredPercent, 50);
  assert.equal(s.percent, 33);
  assert.equal(R.completionSummary([], new Map()).requiredPercent, 100);
  assert.deepEqual(
    R.behindOn(items, p, 4).map((i) => i.resourceId),
    ["b"],
  );
  assert.equal(R.behindOn(items, p, 3).length, 0);
  const a = R.progressUpdate(null, { page: 10, totalPages: 40 }, now) as {
    percent: number;
    status: string;
    startedAt: Date | null;
    completedAt: Date | null;
  };
  assert.equal(a.percent, 25);
  assert.equal(a.status, "reading");
  assert.equal(a.startedAt, now);
  const d = R.progressUpdate(a, { done: true }, new Date(now.getTime() + 5)) as typeof a;
  assert.equal(d.status, "done");
  assert.equal(d.percent, 100);
  assert.ok(d.completedAt);
  assert.equal(d.startedAt, now);
  assert.match(R.progressUpdate(null, { percent: 120 }, now) as string, /0 and 100/);
  assert.match(R.progressUpdate(null, { page: -1, percent: 5 }, now) as string, /whole number/);
  assert.equal(
    (R.progressUpdate(null, { percent: 0 }, now) as { status: string }).status,
    "not_started",
  );
});
test("LIB024/026/028: availability, expiry, broken reports", () => {
  assert.equal(R.classifyProbe(200), "available");
  assert.equal(R.classifyProbe(301), "available");
  assert.equal(R.classifyProbe(404), "unavailable");
  assert.equal(R.classifyProbe(500), "unavailable");
  assert.equal(R.classifyProbe(429), "unknown");
  assert.equal(R.classifyProbe(null, "timed out"), "unavailable");
  assert.equal(R.classifyProbe(null), "unknown");
  assert.equal(R.isProbeable("https://example.org/x"), true);
  assert.equal(R.isProbeable("http://192.168.1.4/x"), false);
  assert.equal(R.isProbeable("http://localhost:3000"), false);
  assert.equal(R.isProbeable("ftp://x"), false);
  assert.equal(R.isProbeable(null), false);
  assert.equal(R.needsRecheck(null, now), true);
  assert.equal(R.needsRecheck(new Date(now.getTime() - 8 * DAY), now), true);
  assert.equal(R.needsRecheck(new Date(now.getTime() - DAY), now), false);
  assert.match(R.expiryProblem(new Date(now.getTime() - 1), now)!, /future/);
  assert.match(R.expiryProblem(new Date(now.getTime() + 6 * 366 * DAY), now)!, /five years/);
  assert.equal(R.expiryProblem(new Date(now.getTime() + DAY), now), null);
  assert.equal(
    R.expiryAction(
      { expiresAt: new Date(now.getTime() - 1), warnedAt: null, revokedAt: null },
      now,
    ),
    "revoke",
  );
  assert.equal(
    R.expiryAction(
      { expiresAt: new Date(now.getTime() + 3 * DAY), warnedAt: null, revokedAt: null },
      now,
    ),
    "warn",
  );
  assert.equal(
    R.expiryAction(
      { expiresAt: new Date(now.getTime() + 3 * DAY), warnedAt: now, revokedAt: null },
      now,
    ),
    "none",
  );
  assert.equal(
    R.expiryAction({ expiresAt: new Date(now.getTime() - 1), warnedAt: null, revokedAt: now }, now),
    "none",
  );
  assert.equal(
    R.expiryAction(
      { expiresAt: new Date(now.getTime() + 30 * DAY), warnedAt: null, revokedAt: null },
      now,
    ),
    "none",
  );
  assert.equal(R.shouldMarkUnavailable(3, "available"), true);
  assert.equal(R.shouldMarkUnavailable(2, "available"), false);
  assert.equal(R.shouldMarkUnavailable(5, "unavailable"), false);
  assert.match(R.brokenDetailProblem("x".repeat(501))!, /500/);
});
test("LIB029/030/031: approval, usefulness, alternatives", () => {
  assert.equal(R.approvalTransition("draft", "in_review"), null);
  assert.equal(R.approvalTransition("in_review", "approved"), null);
  assert.match(R.approvalTransition("draft", "approved")!, /can't go/);
  assert.equal(R.approvalTransition("rejected", "in_review"), null);
  assert.equal(R.visibleToLearners("approved"), true);
  assert.equal(R.visibleToLearners("draft"), false);
  assert.equal(R.usefulnessBand(1.5, 4), "not_enough_data");
  assert.equal(R.usefulnessBand(null, 20), "not_enough_data");
  assert.equal(R.usefulnessBand(2, 8), "low");
  assert.equal(R.usefulnessBand(3.2, 8), "ok");
  assert.equal(R.usefulnessBand(4.5, 8), "high");
  assert.deepEqual(
    R.lowRated([
      { avg: 1, responses: 9 },
      { avg: 2, responses: 6 },
      { avg: 4, responses: 9 },
      { avg: 1, responses: 2 },
    ]).map((x) => x.avg),
    [1, 2],
  );
  assert.match(R.alternativeProblem({ kind: "smell", url: "https://x" })!, /Kind/);
  assert.match(R.alternativeProblem({ kind: "audio" })!, /link or an uploaded/);
  assert.match(R.alternativeProblem({ kind: "audio", url: "ftp://x" })!, /http/);
  assert.equal(R.alternativeProblem({ kind: "captions", mediaAssetId: "m1" }), null);
  assert.deepEqual(
    R.alternativesFor(
      ["deaf"],
      [{ kind: "captions" }, { kind: "braille" }, { kind: "transcript" }],
    ).map((a) => a.kind),
    ["captions", "transcript"],
  );
  assert.equal(R.alternativesFor([], [{ kind: "audio" }]).length, 0);
});
test("LIB034/035: download policy and licence notices", () => {
  assert.equal(R.mayDownload("allowed", "STUDENT"), true);
  assert.equal(R.mayDownload("view_only", "STUDENT"), false);
  assert.equal(R.mayDownload("view_only", "LIBRARIAN"), true);
  assert.equal(R.mayDownload("staff_only", "TRAINER"), false);
  assert.equal(R.mayDownload("staff_only", "SUPER_ADMIN"), true);
  assert.equal(R.mayDownload("weird", "SUPER_ADMIN"), false);
  assert.match(R.downloadPolicyProblem("any")!, /one of/);
  assert.equal(R.licenceState(null, now), "no_expiry");
  assert.equal(R.licenceState(new Date(now.getTime() - 1), now), "expired");
  assert.equal(R.licenceState(new Date(now.getTime() + 10 * DAY), now), "expiring");
  assert.equal(R.licenceState(new Date(now.getTime() + 90 * DAY), now), "valid");
  assert.equal(
    R.noticeText(
      {
        licenceHolder: "Elsevier",
        licenceNotice: "For Measur students only.",
        licenceExpiresAt: new Date(now.getTime() - 1),
      },
      now,
    ),
    "For Measur students only. Licensed from Elsevier. This licence has expired.",
  );
  assert.equal(
    R.noticeText({ licenceHolder: null, licenceNotice: null, licenceExpiresAt: null }, now),
    null,
  );
  assert.match(R.licenceProblem({ notice: "x".repeat(601) }, now)!, /600/);
});
test("LIB037/038/045/040: recommendations, versions, outcome coverage, subscriptions", () => {
  const base = {
    onMyReadingList: false,
    mapsToMyOutcome: false,
    subjectMatches: false,
    avgRating: null,
    ratings: 0,
    popularity: 0,
    alreadyDone: false,
    bookmarked: false,
  };
  assert.equal(
    R.recommendationScore({ ...base, alreadyDone: true, onMyReadingList: true }).score,
    -1,
  );
  const req = R.recommendationScore({
    ...base,
    onMyReadingList: true,
    priority: "required",
    mapsToMyOutcome: true,
  });
  assert.equal(req.score, 12);
  assert.equal(req.reasons.length, 2);
  assert.ok(
    R.recommendationScore({ ...base, subjectMatches: true, avgRating: 4.6, ratings: 9 }).score >
      R.recommendationScore({ ...base, subjectMatches: true, avgRating: 1.5, ratings: 9 }).score,
  );
  assert.equal(R.recommendationScore({ ...base, popularity: 500 }).score, 2);
  assert.deepEqual(
    R.changedFields(
      { title: "a", author: "x", metadata: { y: 1 } },
      { title: "b", author: "x", metadata: { y: 1 } },
    ),
    ["title"],
  );
  assert.deepEqual(Object.keys(R.pickSnapshot({ title: "t", zzz: 1 })).includes("zzz"), false);
  assert.deepEqual(
    R.outcomeCoverage(
      ["o1", "o2"],
      [
        { outcomeId: "o1", strength: "core" },
        { outcomeId: "o1", strength: "supporting" },
      ],
    ),
    [
      { outcomeId: "o1", resources: 2, hasCore: true },
      { outcomeId: "o2", resources: 0, hasCore: false },
    ],
  );
  assert.match(R.strengthProblem("x")!, /core or/);
  assert.match(R.subscriptionProblem({ kind: "available_again" })!, /Choose the resource/);
  assert.match(R.subscriptionProblem({ kind: "new_in_subject", subject: " " })!, /subject/);
  assert.match(R.subscriptionProblem({ kind: "x" })!, /Kind/);
  assert.equal(R.subscriptionProblem({ kind: "new_in_subject", subject: "Welding" }), null);
});
test("LIB039: CSV parsing and validation", () => {
  assert.deepEqual(R.parseCsv('a,b\n"x,1","he said ""hi"""\r\n\n'), [
    ["a", "b"],
    ["x,1", 'he said "hi"'],
  ]);
  const csv =
    "title,type,licence,isbn,doi,externalUrl,publicationDate\nGood Book,ebook,open,9780198506119,,https://x.org,2019\n,ebook,open,,,,\nBad ISBN,ebook,open,9780198506118,,,\nWrong,movie,open,,,,\nGood Book,ebook,open,9780198506119,,,\nLink,oer,restricted,,10.1000/a,ftp://x,2019-13";
  const p = R.parseResourceCsv(csv, now);
  assert.equal(p.error, null);
  assert.equal(p.rows.length, 6);
  assert.deepEqual(p.rows[0].errors, []);
  assert.match(p.rows[1].errors[0], /Title/);
  assert.match(p.rows[2].errors[0], /check digit/);
  assert.match(p.rows[3].errors[0], /Type/);
  assert.ok(p.rows[4].errors.includes("Repeated in this file."));
  assert.ok(p.rows[5].errors.some((e) => /http/.test(e)));
  assert.ok(p.rows[5].errors.some((e) => /YYYY/.test(e)));
  assert.match(R.parseResourceCsv("title\nx", now).error!, /type/);
  assert.match(R.parseResourceCsv("title,type", now).error!, /header row/);
  assert.equal(R.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(R.toCsv(["a", "b"], [{ a: "x,y", b: 2 }]), 'a,b\n"x,y",2\n');
});
test("LIB002/003/005/008/027: provider URLs, parsers and sign-on tickets", () => {
  assert.match(R.providerProblem({ kind: "x", baseUrl: "https://a", name: "n" })!, /Kind/);
  assert.match(R.providerProblem({ kind: "opds", baseUrl: "http://a", name: "n" })!, /https/);
  assert.match(R.providerProblem({ kind: "opds", baseUrl: "https://a", name: " " })!, /name/);
  assert.equal(R.providerProblem({ kind: "opds", baseUrl: "https://a", name: "n" }), null);
  assert.equal(
    R.openLibraryUrl("978-0-19-850611-9"),
    "https://openlibrary.org/api/books?bibkeys=ISBN:9780198506119&format=json&jscmd=data",
  );
  assert.deepEqual(
    R.parseOpenLibrary(
      {
        "ISBN:9780198506119": {
          title: "T",
          authors: [{ name: "A" }],
          publishers: [{ name: "P" }],
          publish_date: "2019",
          number_of_pages: 300,
        },
      },
      "9780198506119",
    ),
    { title: "T", author: "A", publisher: "P", publicationDate: "2019", pages: 300 },
  );
  assert.equal(R.parseOpenLibrary({}, "9780198506119"), null);
  const xml =
    '<feed><entry><title>Fluid &amp; Flow</title><author><name>Jo</name></author><link href="https://x.org/b.epub" type="application/epub+zip"/><id>urn:isbn:978-0-19-850611-9</id></entry><entry><title>No isbn</title></entry><entry><id>x</id></entry></feed>';
  const o = R.parseOpds(xml);
  assert.equal(o.length, 2);
  assert.equal(o[0].title, "Fluid & Flow");
  assert.equal(o[0].author, "Jo");
  assert.equal(o[0].url, "https://x.org/b.epub");
  assert.equal(o[0].isbn, "978-0-19-850611-9");
  assert.equal(o[1].isbn, null);
  assert.equal(
    R.oembedUrl("https://www.youtube.com/oembed/", "https://youtu.be/x"),
    "https://www.youtube.com/oembed?url=https%3A%2F%2Fyoutu.be%2Fx&format=json",
  );
  assert.equal(R.parseOembed({ title: "V", provider_name: "YouTube" })!.provider, "YouTube");
  assert.equal(R.parseOembed({}), null);
  assert.equal(
    R.proxyLaunchUrl("https://proxy.college.ac.ke/", "https://db.org/a?b=1"),
    "https://proxy.college.ac.ke/login?url=https%3A%2F%2Fdb.org%2Fa%3Fb%3D1",
  );
  const t = R.signonTicket("s3cret", "u1", "STUDENT", 1_000_000, 300);
  assert.deepEqual(R.verifySignon("s3cret", t, 1_100_000), { userId: "u1", role: "STUDENT" });
  assert.equal(R.verifySignon("other", t, 1_100_000), null);
  assert.equal(R.verifySignon("s3cret", t, 1_400_000), null);
  assert.equal(R.verifySignon("s3cret", t + "x", 1_100_000), null);
  assert.equal(R.verifySignon("s3cret", "junk", 0), null);
});
