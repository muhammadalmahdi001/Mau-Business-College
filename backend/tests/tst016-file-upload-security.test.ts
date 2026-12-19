import test from "node:test";
import assert from "node:assert/strict";
import * as COL from "../src/lib/a44-col-rules.js";
import * as FIL from "../src/lib/a36-fil-rules.js";
import { uploadProblem } from "../src/lib/a39-perf-rules.js";
import { uploadProblems, safeName, objectKeyFor } from "../src/lib/a45-intg-rules.js";
import { BLOCKED_EXT } from "../src/lib/a37-sup-rules.js";
// A45 TST016 — file-upload security: dangerous types, double extensions, path tricks, size, malware verdicts.
const att = (fileName: string, mimeType = "application/pdf", bytes = 1000) =>
  COL.attachmentProblems({ fileName, mimeType, bytes }, 0);
test("programs and scripts are refused, including double extensions", () => {
  for (const n of ["a.exe", "a.pdf.exe", "run.sh", "x.js", "y.ps1", "z.apk"])
    assert.ok(att(n).length, n);
  assert.equal(att("notes.pdf").length, 0);
});
test("path traversal and empty names are refused", () => {
  for (const n of ["../etc/passwd", "a/b.pdf", "a\\b.pdf", ""])
    assert.ok(att(n).length, JSON.stringify(n));
  assert.ok(
    uploadProblems({
      fileName: "../x.pdf",
      mimeType: "application/pdf",
      bytes: 10,
      ownerType: "course",
    }).length,
  );
});
test("extension must match the declared type", () => {
  assert.ok(att("photo.pdf", "image/png").length);
  assert.ok(att("a.pdf", "application/x-msdownload").length);
});
test("size limits hold", () => {
  assert.ok(att("big.pdf", "application/pdf", 20 * 1048576).length);
  assert.ok(
    uploadProblems({
      fileName: "a.pdf",
      mimeType: "application/pdf",
      bytes: 0,
      ownerType: "course",
    }).length,
  );
  assert.ok(
    uploadProblems({
      fileName: "a.pdf",
      mimeType: "application/pdf",
      bytes: 30 * 1048576,
      ownerType: "course",
    }).length,
  );
});
test("support uploads block executables and HTML/SVG", () => {
  for (const n of ["a.exe", "a.html", "a.svg", "a.jar", "a.pdf.bat"])
    assert.ok(BLOCKED_EXT.test(n), n);
  assert.ok(!BLOCKED_EXT.test("report.pdf"));
});
test("chunked upload plan is validated", () => {
  assert.ok(uploadProblem({ fileName: "a.pdf", totalBytes: -1, chunkBytes: 1000 }));
  assert.equal(
    uploadProblem({ fileName: "a.pdf", totalBytes: 5_000_000, chunkBytes: 1_000_000 }),
    null,
  );
});
test("clamd replies are read correctly and an unreadable reply is an error, never clean", () => {
  assert.equal(FIL.parseClamReply("stream: OK\0").verdict, "clean");
  const bad = FIL.parseClamReply("stream: Eicar-Signature FOUND");
  assert.equal(bad.verdict, "infected");
  assert.equal(bad.signature, "Eicar-Signature");
  assert.equal(FIL.parseClamReply("").verdict, "error");
  assert.equal(FIL.parseClamReply("INSTREAM size limit exceeded. ERROR").verdict, "error");
});
test("stored names are sanitised and keys cannot escape their folder", () => {
  assert.equal(safeName("../../é vil name!.pdf").includes("/"), false);
  assert.equal(safeName(".."), "file");
  assert.equal(safeName("."), "file");
  const k = objectKeyFor({
    ownerType: "course",
    ownerRef: "..",
    fileName: "a b.pdf",
    nonce: "n1",
    now: new Date("2027-01-01"),
  });
  assert.ok(!k.split("/").includes(".."));
  assert.ok(k.startsWith("course/"));
});
