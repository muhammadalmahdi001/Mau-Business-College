import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a36-fil-rules.ts";

const now = new Date("2026-12-20T09:00:00Z");
const MB = R.MB;
test("FIL006/007/008: quotas — most specific rule, readable refusal", () => {
  const rules = [
    { scope: "global", scopeId: null, maxMb: 1000 },
    { scope: "user", scopeId: null, maxMb: 50 },
    { scope: "user", scopeId: "u1", maxMb: 200 },
    { scope: "course", scopeId: "c1", maxMb: 100 },
  ];
  const p = R.pickRules(rules, "u1", "c1");
  assert.equal(p.user!.maxMb, 200);
  assert.equal(R.pickRules(rules, "u2", null).user!.maxMb, 50);
  assert.equal(R.pickRules(rules, "u2", null).course, null);
  assert.equal(
    R.quotaProblem(
      rules,
      { global: 10 * MB, user: 100 * MB, course: 10 * MB },
      10 * MB,
      "u1",
      "c1",
    ),
    null,
  );
  assert.match(
    R.quotaProblem(rules, { global: 0, user: 195 * MB, course: 0 }, 10 * MB, "u1", "c1")!,
    /your 200 MB/,
  );
  assert.match(
    R.quotaProblem(rules, { global: 0, user: 0, course: 95 * MB }, 10 * MB, "u1", "c1")!,
    /course has reached/,
  );
  assert.match(
    R.quotaProblem(rules, { global: 995 * MB, user: 0, course: null }, 10 * MB, "u1", null)!,
    /college file store is full/,
  );
  assert.equal(R.quotaProblem([], { global: 1e12, user: 1e12, course: 1e12 }, 1e9, "u", "c"), null);
  assert.match(R.quotaRuleProblem("team", null, 5)!, /Scope/);
  assert.match(R.quotaRuleProblem("user", null, 0)!, /whole number/);
  assert.match(R.quotaRuleProblem("course", null, 5)!, /Choose the course/);
  assert.match(R.quotaRuleProblem("global", "x", 5)!, /no target/);
  assert.equal(R.quotaRuleProblem("user", "u1", 5), null);
  assert.equal(R.quotaStatus(null, 5).level, "unlimited");
  assert.equal(R.quotaStatus(100, 80 * MB).level, "warning");
  assert.equal(R.quotaStatus(100, 95 * MB).level, "critical");
  assert.equal(R.quotaStatus(100, 100 * MB).level, "full");
  assert.equal(R.quotaStatus(100, 10 * MB).percent, 10);
});
test("FIL005: built-in scanner and clamd replies", () => {
  assert.equal(R.scanBuffer(Buffer.from(R.EICAR), "a.txt", "text/plain").verdict, "infected");
  assert.equal(
    R.scanBuffer(Buffer.from("%PDF-1.4 hello"), "notes.pdf", "application/pdf").verdict,
    "clean",
  );
  assert.equal(
    R.scanBuffer(Buffer.from("%PDF"), "invoice.pdf.exe", "application/pdf").signature,
    "Heuristic.DoubleExtension",
  );
  assert.equal(
    R.scanBuffer(Buffer.from([0x4d, 0x5a, 0x90, 0]), "x.pdf", "application/pdf").signature,
    "Heuristic.WindowsExecutable",
  );
  assert.equal(
    R.scanBuffer(Buffer.from([0x7f, 0x45, 0x4c, 0x46]), "x.zip", "application/zip").signature,
    "Heuristic.ElfExecutable",
  );
  assert.equal(
    R.scanBuffer(Buffer.from("%PDF <script>alert(1)</script>"), "a.pdf", "application/pdf").verdict,
    "suspicious",
  );
  assert.equal(
    R.scanBuffer(Buffer.from("MZ plain text doc"), "a.exe", "application/octet-stream").verdict,
    "clean",
  );
  assert.equal(R.parseClamReply("stream: OK\0").verdict, "clean");
  assert.equal(
    R.parseClamReply("stream: Win.Test.EICAR_HDB-1 FOUND").signature,
    "Win.Test.EICAR_HDB-1",
  );
  assert.equal(R.parseClamReply("INSTREAM size limit exceeded. ERROR").verdict, "error");
  assert.equal(R.parseClamReply("").verdict, "error");
  assert.equal(R.blocksUse("infected"), true);
  assert.equal(R.blocksUse("clean"), false);
  assert.equal(R.verdictToStatus("suspicious"), "suspicious");
});
test("FIL010/020: metadata and categories", () => {
  assert.equal(R.metaProblem({ title: "x", category: "lecture", tags: ["a"] }), null);
  assert.match(R.metaProblem({ category: "nope" })!, /Category/);
  assert.match(R.metaProblem({ tags: Array(16).fill("t") })!, /15 tags/);
  assert.match(R.metaProblem({ title: "x".repeat(201) })!, /200/);
  assert.match(R.metaProblem({ sensitivity: "secret" })!, /Sensitivity/);
  assert.deepEqual(R.normaliseTags([" Term1 ", "term1", "", "Lab"]), ["term1", "lab"]);
  assert.equal(R.defaultCategory("video", "upload"), "lecture");
  assert.equal(R.defaultCategory("document", "upload"), "other");
  assert.equal(R.defaultCategory("document", "evidence"), "evidence");
  assert.match(R.categoryChangeProblem("TRAINER", "other", "exam")!, /exam office/);
  assert.equal(R.categoryChangeProblem("EXAMINATION_OFFICER", "other", "exam"), null);
  assert.match(R.categoryChangeProblem("TRAINER", "exam", "other")!, /exam office/);
  assert.match(R.categoryChangeProblem("TRAINER", "other", "bogus")!, /Category/);
});
test("FIL021: folder names, depth, cycles and paths", () => {
  const nodes = [
    { id: "a", parentId: null, name: "Term 1" },
    { id: "b", parentId: "a", name: "Labs" },
    { id: "c", parentId: "b", name: "Week 1" },
    { id: "d", parentId: null, name: "Archive" },
  ];
  assert.match(R.folderNameProblem(" ")!, /name/);
  assert.match(R.folderNameProblem("a/b")!, /cannot contain/);
  assert.equal(R.folderNameProblem("Week 2"), null);
  assert.match(R.folderNameProblem("..")!, /isn't allowed/);
  assert.equal(R.wouldCycle(nodes, "a", "c"), true);
  assert.equal(R.wouldCycle(nodes, "a", "a"), true);
  assert.equal(R.wouldCycle(nodes, "c", "d"), false);
  assert.equal(R.wouldCycle(nodes, "a", null), false);
  assert.match(R.moveProblem(nodes, "a", "c")!, /inside itself/);
  assert.equal(R.moveProblem(nodes, "c", "d"), null);
  assert.match(
    R.moveProblem([...nodes, { id: "e", parentId: "d", name: "Labs" }], "b", "d")!,
    /already has/,
  );
  assert.equal(R.depthOf(nodes, "c"), 3);
  assert.equal(R.pathOf(nodes, "c"), "/Term 1/Labs/Week 1");
  assert.equal(R.pathOf(nodes, null), "/");
  const deep = Array.from({ length: 8 }, (_, i) => ({
    id: "n" + i,
    parentId: i ? "n" + (i - 1) : null,
    name: "L" + i,
  }));
  assert.match(
    R.moveProblem([...deep, { id: "x", parentId: null, name: "X" }], "x", "n7")!,
    /levels deep/,
  );
});
test("FIL011/012: replacement and restore rules", () => {
  const a = { id: "1", ownerUserId: "u", kind: "document" },
    b = { id: "2", ownerUserId: "u", kind: "document" };
  assert.equal(R.replaceProblem(a, b, "u", "TRAINER"), null);
  assert.match(R.replaceProblem(a, a, "u", "TRAINER")!, /different file/);
  assert.match(R.replaceProblem(a, { ...b, kind: "video" }, "u", "TRAINER")!, /another document/);
  assert.match(
    R.replaceProblem(a, { ...b, ownerUserId: "z" }, "u", "TRAINER")!,
    /uploaded yourself/,
  );
  assert.equal(R.replaceProblem(a, { ...b, ownerUserId: "z" }, "u", "SUPER_ADMIN"), null);
  assert.equal(R.nextVersionNo(3), 4);
  assert.match(R.restoreProblem(3, 3, [1, 2])!, /already the live/);
  assert.match(R.restoreProblem(3, 9, [1, 2])!, /isn't in the history/);
  assert.equal(R.restoreProblem(3, 2, [1, 2]), null);
});
test("FIL018/019: duplicates and search syntax", () => {
  const g = R.groupDuplicates([
    { sha256: "x", sizeBytes: 10 },
    { sha256: "x", sizeBytes: 10 },
    { sha256: "x", sizeBytes: 10 },
    { sha256: "y", sizeBytes: 5 },
    { sha256: null, sizeBytes: 1 },
    { sha256: null, sizeBytes: 1 },
    { sha256: "x", sizeBytes: 11 },
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].length, 3);
  assert.equal(R.wastedBytes(g), 20);
  const s = R.parseSearch(
    "lab report kind:Document cat:evidence tag:Term1 from:2026-01-01 to:2026-06-30 min:1 max:20",
  );
  assert.equal(s.text, "lab report");
  assert.equal(s.kind, "document");
  assert.equal(s.category, "evidence");
  assert.equal(s.tag, "term1");
  assert.equal(s.minMb, 1);
  assert.equal(s.maxMb, 20);
  assert.equal(s.from!.getUTCFullYear(), 2026);
  assert.equal(R.searchProblem(s), null);
  assert.match(R.searchProblem(R.parseSearch("from:2026-06-01 to:2026-01-01"))!, /before/);
  assert.match(R.searchProblem(R.parseSearch("kind:movie"))!, /kind must/);
  assert.match(R.searchProblem(R.parseSearch("cat:zzz"))!, /category must/);
  assert.equal(R.parseSearch("from:garbage x").from, undefined);
  assert.equal(R.parseSearch("").text, "");
});
test("FIL022/023: bulk manifest and download selection", () => {
  const ok = R.validateManifest([
    { name: "a.pdf", mimeType: "application/pdf", sizeBytes: 100 },
    { name: "A.PDF", mimeType: "application/pdf", sizeBytes: 100 },
    { name: "run.exe", mimeType: "application/x-msdownload", sizeBytes: 5 },
    { name: "z.png", mimeType: "image/png", sizeBytes: 0 },
    { name: "pic.png", mimeType: "image/png", sizeBytes: 50 },
  ]);
  assert.equal(ok.accepted.length, 2);
  assert.equal(ok.rejected.length, 3);
  assert.match(ok.rejected[0].reason, /twice/);
  assert.equal(ok.totalBytes, 150);
  assert.equal(ok.ok, true);
  assert.match(R.validateManifest([]).batchProblem!, /at least one/);
  assert.match(
    R.validateManifest(
      Array.from({ length: 51 }, (_, i) => ({
        name: `f${i}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 1,
      })),
    ).batchProblem!,
    /at most 50/,
  );
  assert.match(
    R.validateManifest([{ name: "big.zip", mimeType: "application/zip", sizeBytes: 1001 * MB }])
      .batchProblem!,
    /limit is 1000/,
  );
  assert.match(R.downloadSelectionProblem([])!, /at least one/);
  assert.match(
    R.downloadSelectionProblem(Array.from({ length: 101 }, (_, i) => "i" + i))!,
    /At most 100/,
  );
  assert.equal(R.downloadSelectionProblem(["a", "a"]), null);
  assert.deepEqual(
    R.zipNames([
      { id: "1", name: "a.pdf" },
      { id: "2", name: "a.pdf" },
      { id: "3", name: "a.pdf" },
      { id: "4", name: "notes" },
      { id: "5", name: "notes" },
    ]).map((z) => z.entry),
    ["a.pdf", "a (1).pdf", "a (2).pdf", "notes", "notes (1)"],
  );
});
test("FIL024/025: retention policies and archive", () => {
  assert.match(R.policyProblem({ key: "X", retainDays: 10, action: "archive" })!, /lowercase/);
  assert.match(R.policyProblem({ key: "ok-key", retainDays: 0, action: "archive" })!, /between 1/);
  assert.match(
    R.policyProblem({ key: "ok-key", retainDays: 10, action: "burn" })!,
    /archive or delete/,
  );
  assert.equal(R.policyProblem({ key: "ok-key", retainDays: 365, action: "delete" }), null);
  const ps = [
    { key: "ev", category: "evidence", retainDays: 365, action: "delete", active: true },
    { key: "all", category: null, retainDays: 30, action: "archive", active: true },
    { key: "off", category: "lecture", retainDays: 9, action: "archive", active: false },
  ];
  assert.equal(R.policyFor(ps, "evidence")!.key, "ev");
  assert.equal(R.policyFor(ps, "lecture"), null);
  assert.equal(R.policyFor(ps, "x", "all")!.key, "all");
  const created = new Date("2026-01-01T00:00:00Z");
  assert.equal(R.retainUntilFor(created, 10).toISOString().slice(0, 10), "2026-01-11");
  const base = {
    retainUntil: new Date(now.getTime() - 1),
    retentionAction: "archive",
    archivedAt: null,
    deletedAt: null,
    sensitivity: "normal",
  };
  assert.equal(R.retentionDue(base, now), "archive");
  assert.equal(R.retentionDue({ ...base, archivedAt: now }, now), "none");
  assert.equal(R.retentionDue({ ...base, retentionAction: "delete" }, now), "delete");
  assert.equal(
    R.retentionDue({ ...base, retentionAction: "delete", sensitivity: "sensitive" }, now),
    "request_delete",
  );
  assert.equal(R.retentionDue({ ...base, retainUntil: new Date(now.getTime() + 1) }, now), "none");
  assert.equal(R.retentionDue({ ...base, deletedAt: now }, now), "none");
  assert.equal(R.retentionDue({ ...base, retainUntil: null }, now), "none");
  assert.match(
    R.archiveProblem({ archivedAt: null, deletedAt: now, sensitivity: "normal" }, false)!,
    /recovery bin/,
  );
  assert.match(
    R.archiveProblem({ archivedAt: now, deletedAt: null, sensitivity: "normal" }, false)!,
    /already archived/,
  );
  assert.match(
    R.archiveProblem({ archivedAt: null, deletedAt: null, sensitivity: "normal" }, true)!,
    /isn't archived/,
  );
  assert.equal(
    R.archiveProblem({ archivedAt: now, deletedAt: null, sensitivity: "normal" }, true),
    null,
  );
});
test("FIL026/027: approval is two-person; deletion is recoverable for 30 days", () => {
  assert.equal(R.needsApproval("sensitive", "other"), true);
  assert.equal(R.needsApproval("normal", "evidence"), true);
  assert.equal(R.needsApproval("normal", "lecture"), false);
  assert.match(
    R.approvalProblem({ status: "pending", requestedById: "a" }, "a")!,
    /different person/,
  );
  assert.equal(R.approvalProblem({ status: "pending", requestedById: "a" }, "b"), null);
  assert.match(
    R.approvalProblem({ status: "approved", requestedById: "a" }, "b")!,
    /already approved/,
  );
  assert.match(R.deletionReasonProblem("short")!, /10 characters/);
  assert.equal(R.deletionReasonProblem("Duplicate upload, replaced"), null);
  const p = R.purgeAfterFrom(now);
  assert.equal((p.getTime() - now.getTime()) / 86_400_000, 30);
  assert.match(
    R.recoverProblem({ deletedAt: null, purgeAfter: null }, now)!,
    /isn't in the recovery/,
  );
  assert.match(
    R.recoverProblem({ deletedAt: now, purgeAfter: new Date(now.getTime() - 1) }, now)!,
    /window has closed/,
  );
  assert.equal(R.recoverProblem({ deletedAt: now, purgeAfter: p }, now), null);
  assert.equal(
    R.purgeable(
      { deletedAt: now, purgeAfter: new Date(now.getTime() - 1), retainUntil: null },
      now,
    ),
    true,
  );
  assert.equal(
    R.purgeable(
      {
        deletedAt: now,
        purgeAfter: new Date(now.getTime() - 1),
        retainUntil: new Date(now.getTime() + 5),
      },
      now,
    ),
    false,
  );
  assert.equal(R.purgeable({ deletedAt: null, purgeAfter: null, retainUntil: null }, now), false);
  assert.equal(R.daysLeft(p, now), 30);
  assert.equal(R.daysLeft(null, now), null);
  assert.equal(R.underHold(null, now), false);
});
test("FIL028/032: usage summary and integrity verdicts", () => {
  const s = R.summariseUsage(
    [
      { ownerUserId: "u1", courseId: "c1", kind: "video", sizeBytes: 900, category: "lecture" },
      { ownerUserId: "u1", courseId: null, kind: "document", sizeBytes: 100, category: "other" },
      { ownerUserId: "u2", courseId: "c1", kind: "document", sizeBytes: 50, category: "lecture" },
    ],
    1,
  );
  assert.equal(s.totalBytes, 1050);
  assert.equal(s.files, 3);
  assert.equal(s.byKind[0].key, "video");
  assert.equal(s.topUsers.length, 1);
  assert.equal(s.topUsers[0].key, "u1");
  assert.equal(s.topCourses[0].bytes, 950);
  assert.equal(s.byCategory.find((c) => c.key === "lecture")!.files, 2);
  assert.equal(R.humanSize(512), "512 B");
  assert.equal(R.humanSize(2048), "2 KB");
  assert.equal(R.humanSize(5 * MB), "5.0 MB");
  assert.equal(R.humanSize(3 * 1073741824), "3.00 GB");
  assert.equal(R.integrityVerdict("a", "a").ok, true);
  assert.equal(R.integrityVerdict("a", "b").ok, false);
  assert.match(R.integrityVerdict("a", null).detail, /missing/);
  assert.equal(R.integrityVerdict(null, "z").ok, true);
  assert.equal(R.integrityBatch(1000), 200);
  assert.equal(R.integrityBatch(0), 50);
});
test("FIL034/035: exam-file access and log rules", () => {
  assert.equal(R.examFileAccess("EXAMINATION_OFFICER", false).allowed, true);
  assert.equal(R.examFileAccess("EXTERNAL_EXAMINER", true).allowed, true);
  assert.match(R.examFileAccess("EXTERNAL_EXAMINER", false).reason!, /doesn't cover/);
  assert.match(R.examFileAccess("TRAINER", true).reason!, /exam office/);
  assert.equal(R.examFileAccess("STUDENT", false).allowed, false);
  assert.equal(R.isRestricted("restricted_exam", "other"), true);
  assert.equal(R.isRestricted("normal", "exam"), true);
  assert.equal(R.isRestricted("normal", "other"), false);
  assert.match(R.logFilterProblem({ action: "steal" })!, /action must/);
  assert.match(R.logFilterProblem({ from: "x" })!, /valid date/);
  assert.equal(R.logFilterProblem({ action: "download", from: "2026-01-01" }), null);
  assert.equal(R.mayReadLog("STUDENT", true), true);
  assert.equal(R.mayReadLog("STUDENT", false), false);
  assert.equal(R.mayReadLog("AUDITOR", false), true);
});
