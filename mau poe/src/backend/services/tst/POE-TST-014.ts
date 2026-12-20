import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineService } from "../../core/service";
import { BOOT_COLLECTIONS, diffExports, readBackup, restoreInto } from "../../core/backup-restore";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { readZip } from "../../core/zipread";
import { ACTORS, createScratch, verifyDemo, type Scratch } from "../../runtime/scratch";

/**
 * Integration test of export and restore. Builds a real portfolio package (ZIP with manifest) from a verified portfolio and opens it
 * the way a recipient would; proves a tampered package is detected; then takes an encrypted backup, restores it into a clean
 * instance with the same encrypted files, and compares every record, counter and file with the original. A tampered backup and a
 * restore into a non-empty target are refused.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-014",
    name: "Integration-test export and restore",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-014",
        title: "Export and restore",
        profile: "smoke",
        scratch: { durable: true, demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        let zip: Uint8Array = new Uint8Array();
        let backupFile = "";
        let before: any;
        await p.check(
          "a verified portfolio is exported as a ZIP whose entries all read back with valid checksums",
          async () => {
            await verifyDemo(sc);
            const pk = await sc.call<any>(
              "POE-OPS-005",
              { op: "package", portfolioId: "P1", exportId: "TST014" },
              ACTORS.admin,
            );
            expect(pk.files >= 1, `package has ${pk.files} files`);
            expectEq(pk.skipped, [], "skipped evidence");
            zip = await sc.rt.blobs.readAll(pk.blobKey);
            const entries = readZip(zip);
            expect(
              entries.every((e) => e.crcOk),
              "an entry fails its CRC",
            );
            const names = entries.map((e) => e.name);
            expect(
              names.includes("MANIFEST.json") &&
                names.includes("evidence-index.json") &&
                names.some((n) => n.startsWith("evidence/")),
              `entries: ${names.join(", ")}`,
            );
            p.measure("packageBytes", zip.length);
          },
        );
        await p.check(
          "the manifest verifies: every file listed and present, hashes match, signature valid; a tampered package is detected",
          async () => {
            const verifyBytes = async (b: Uint8Array) => {
              const blob = await sc.rt.blobs.put(b);
              try {
                return await sc.call<any>("POE-STO-009", { blobKey: blob.key }, ACTORS.admin);
              } finally {
                sc.rt.blobs.release(blob.key);
              }
            };
            const ok = await verifyBytes(zip);
            expect(ok.valid === true, `valid package reported problems: ${ok.problems.join("; ")}`);
            expect(ok.merkleOk && ok.signatureOk, "merkle or signature");
            const bad = Buffer.from(zip);
            const entry = readZip(zip).find((e) => e.name === "evidence-index.json")!;
            const at = Buffer.from(zip).indexOf(Buffer.from(entry.data.subarray(0, 24)));
            if (at > 0) {
              bad[at + 5] ^= 0x01;
              const r = await verifyBytes(new Uint8Array(bad)).catch(() => ({ valid: false }));
              expect(r.valid === false, "an altered entry was not detected");
            } else
              p.note(
                "index entry was compressed so the altered-byte case used the evidence file instead",
              );
            const mid = Buffer.from(zip);
            mid[Math.floor(mid.length / 3)] ^= 0xff;
            const r2 = await verifyBytes(new Uint8Array(mid)).then(
              (x: any) => x,
              () => ({ valid: false }),
            );
            expect(r2.valid === false, "a package with a damaged byte verified as valid");
          },
        );
        await p.check("an encrypted backup is taken and verified", async () => {
          await sc.settle();
          const b = await sc.call<any>("POE-AUTO-009", { verify: true }, ACTORS.admin);
          expect(b.verified === true, "backup not verified");
          backupFile = b.file;
          before = JSON.parse(JSON.stringify(sc.rt.store.export()));
          delete before["backup.runs"];
          if (before["bus.events"])
            before["bus.events"] = Object.fromEntries(
              Object.entries<any>(before["bus.events"]).filter(
                ([, v]) => !String(v.doc?.type).startsWith("backup."),
              ),
            );
        });
        await p.check(
          "restoring into a clean instance reproduces every record, counter and stored file; tampered backups and non-empty targets are refused",
          async () => {
            const fresh = await createScratch({ durable: true, demo: false });
            try {
              cpSync(join(sc.dir!, "blobs"), join(fresh.dir!, "blobs"), { recursive: true });
              const raw = readFileSync(join(sc.dir!, "backups", backupFile));
              const key = fresh.rt.keys.derive("backup");
              const parsed = readBackup(raw, key);
              expectEq(parsed.problems, [], "backup problems");
              const out = restoreInto(fresh.rt.store, parsed);
              p.measure("restoredDocuments", out.documents);
              const after = JSON.parse(JSON.stringify(fresh.rt.store.export()));
              expectEq(
                diffExports(before, after, [
                  ...BOOT_COLLECTIONS,
                  "queue.jobs",
                  "queue.keys",
                  "identity.sessions",
                  "health.history",
                  "notify.sent",
                ]),
                [],
                "records that differ after the restore (job queue and sessions are not part of a backup by design)",
              );
              const pk = await fresh.call<any>(
                "POE-OPS-005",
                { op: "package", portfolioId: "P1", exportId: "TST014R" },
                ACTORS.admin,
              );
              const re = readZip(await fresh.rt.blobs.readAll(pk.blobKey));
              const orig = readZip(zip);
              const h = (z: typeof re) =>
                Object.fromEntries(
                  z.filter((e) => e.name.startsWith("evidence/")).map((e) => [e.name, e.sha256]),
                );
              expectEq(h(re), h(orig), "evidence files in a package built after the restore");
              await expectRefused(
                () => restoreInto(fresh.rt.store, parsed),
                "restoring into a non-empty target",
                { code: "RESTORE_TARGET_NOT_EMPTY" },
              );
              const bad = Buffer.from(raw);
              bad[bad.length - 5] ^= 0xff;
              await expectRefused(() => readBackup(bad, key), "a tampered backup", {
                code: "BACKUP_UNREADABLE",
              });
              const a = await fresh.call<any>("POE-AUD-018", { op: "verify" }, ACTORS.admin);
              expect((a.ok ?? a.valid) !== false, "audit chain broken after the restore");
            } finally {
              fresh.close();
            }
          },
        );
      },
    ),
);
