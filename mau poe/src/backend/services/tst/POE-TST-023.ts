import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import { addLoginUser, launchBrowser, signIn } from "../../runtime/browser";
import { makeNoisePng, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Test of low-bandwidth recovery in the real console. A ~2.5 MB photo is sent in 1 MB parts while the network misbehaves:
 *  1. the connection drops for part of the upload (requests are cut at the socket): the console says it is retrying, resumes, and the
 *     stored evidence is byte-identical to the file; no part is stored twice;
 *  2. the page is closed after the first part arrives (a phone running out of battery or signal): choosing the same file again
 *     continues from where the server says it stopped and sends only what is missing;
 *  3. a slow link (every part delayed) still completes within the console's patience and keeps the progress bar moving.
 * The network faults are injected in the browser, so this proves the console's recovery, not any particular mobile network.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-023",
    name: "Test low-bandwidth recovery where applicable",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-023",
        title: "Low-bandwidth recovery (real browser)",
        profile: "smoke",
        scratch: { demo: true, start: new Date() },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const browser = await launchBrowser();
        if (!browser) {
          p.skip(
            "every check in this probe",
            "no Chromium available through Playwright (set POE_PLAYWRIGHT_PATH)",
          );
          return;
        }
        const srv = await sc.listen();
        addLoginUser(sc, "amina", "correct horse battery", "L1", ["student"]);
        const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
        const png = await makeNoisePng(1000, 850, 99, 850);
        expect(
          png.length > 2.2 * 1024 * 1024 && png.length < 3.4 * 1024 * 1024,
          `test file is ${png.length} bytes`,
        );
        p.measure("fileBytes", png.length);
        const tmp = mkdtempSync(join(tmpdir(), "poe-up-"));
        const file = join(tmp, "site-photo.png");
        writeFileSync(file, png);
        /* a real file on disk keeps its modification time, as a file chosen again by a learner does */ const chunkReqs: Array<{
          offset: number;
          outcome: string;
        }> = [];
        const evidenceFor = (title: string) =>
          sc.rt.store
            .list<any>(C.evidence)
            .map((x) => x.doc)
            .filter((e) => e.title === title);
        try {
          const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
          });
          await context.addInitScript("window.__name = (f) => f;");
          const page = await context.newPage();
          await signIn(page, srv.url, "amina", "correct horse battery");
          const open = async () => {
            await page.goto(srv.url + "/#/upload");
            await page.waitForSelector("#up-f");
          };
          const fill = async (title: string) => {
            await page.locator("#up-f").setInputFiles(file);
            await page.locator("#up-t").fill(title);
            await page.locator("#up-a").fill("Site photo showing a finished bench");
            await page.locator("#up-c").fill("C3");
          };
          let mode: "ok" | "drop" | "slow" | "stop_after_first" = "ok";
          let dropped = 0;
          let served = 0;
          await page.route("**/api/poe/uploads/*/chunk", async (route: any) => {
            const offset = Number(route.request().headers()["x-chunk-offset"]);
            if (mode === "drop" && offset > 0 && dropped < 2) {
              dropped++;
              chunkReqs.push({ offset, outcome: "dropped" });
              return route.abort("connectionreset");
            }
            if (mode === "stop_after_first" && served >= 1) {
              chunkReqs.push({ offset, outcome: "dropped" });
              return route.abort("connectionreset");
            }
            if (mode === "slow") await new Promise((r) => setTimeout(r, 700));
            served++;
            chunkReqs.push({ offset, outcome: "sent" });
            return route.continue();
          });
          await p.check(
            "the connection drops twice mid-upload: the console says it is retrying, resumes, and the stored file is byte-identical",
            async () => {
              mode = "drop";
              await open();
              await fill("Site photo (flaky link)");
              await page.getByRole("button", { name: /^Upload/ }).click();
              let sawRetry = false;
              for (let k = 0; k < 400 && evidenceFor("Site photo (flaky link)").length === 0; k++) {
                if (!sawRetry && /retrying/i.test(await page.locator("main").innerText()))
                  sawRetry = true;
                await new Promise((r) => setTimeout(r, 100));
              }
              const ev = evidenceFor("Site photo (flaky link)");
              expectEq(ev.length, 1, "evidence records");
              expect(sawRetry, "the console never told the learner it was retrying");
              expectEq(sha(await sc.rt.blobs.readAll(ev[0].fileKey)), sha(png), "stored file");
              expectEq(dropped, 2, "requests dropped");
              const sent = chunkReqs.filter((c) => c.outcome === "sent").map((c) => c.offset);
              expectEq(new Set(sent).size, sent.length, "parts stored twice");
              expectEq(sent.length, Math.ceil(png.length / (1024 * 1024)), "parts sent");
            },
          );
          await p.check(
            "the page is closed after the first part arrives; choosing the same file again sends only the missing parts",
            async () => {
              chunkReqs.length = 0;
              served = 0;
              mode = "stop_after_first";
              await open();
              await fill("Site photo (interrupted)");
              await page.getByRole("button", { name: /^Upload/ }).click();
              for (let k = 0; k < 100 && served < 1; k++)
                await new Promise((r) => setTimeout(r, 100));
              expect(served >= 1, "the first part never arrived");
              await new Promise((r) => setTimeout(r, 600));
              const sessions = sc.rt.store
                .list<any>(C.upload)
                .map((x) => x.doc)
                .filter((u) => u.filename === "site-photo.png" && u.status === "open");
              expectEq(sessions.length, 1, "open upload sessions after the interruption");
              expectEq(sessions[0].received.length, 1, "parts the server holds");
              expectEq(
                evidenceFor("Site photo (interrupted)").length,
                0,
                "evidence created by an unfinished upload",
              );
              await page.reload();
              await page.waitForSelector("#up-f");
              mode = "ok";
              chunkReqs.length = 0;
              await fill("Site photo (interrupted)");
              await page.getByRole("button", { name: /^Upload/ }).click();
              for (let k = 0; k < 300 && evidenceFor("Site photo (interrupted)").length === 0; k++)
                await new Promise((r) => setTimeout(r, 100));
              const ev = evidenceFor("Site photo (interrupted)");
              expectEq(ev.length, 1, "evidence records after resuming");
              expectEq(sha(await sc.rt.blobs.readAll(ev[0].fileKey)), sha(png), "stored file");
              const sentAgain = chunkReqs.filter((c) => c.outcome === "sent").map((c) => c.offset);
              expect(
                !sentAgain.includes(0),
                `the first part was sent again (${sentAgain.join(", ")})`,
              );
              expectEq(
                sentAgain.length,
                Math.ceil(png.length / (1024 * 1024)) - 1,
                "parts sent after resuming",
              );
              expectEq(
                sc.rt.store
                  .list<any>(C.upload)
                  .filter((x) => x.doc.filename === "site-photo.png" && x.doc.status === "open")
                  .length,
                0,
                "open sessions left behind",
              );
            },
          );
          await p.check(
            "on a slow link every part is delayed, the progress bar keeps moving and the upload still completes",
            async () => {
              mode = "slow";
              await open();
              await fill("Site photo (slow link)");
              await page.getByRole("button", { name: /^Upload/ }).click();
              const seen = new Set<number>();
              for (let k = 0; k < 400 && evidenceFor("Site photo (slow link)").length === 0; k++) {
                const v = await page
                  .locator("progress")
                  .getAttribute("value")
                  .catch(() => null);
                if (v !== null) seen.add(Number(v));
                await new Promise((r) => setTimeout(r, 100));
              }
              expectEq(evidenceFor("Site photo (slow link)").length, 1, "evidence records");
              expect(seen.size >= 2, `the progress bar showed only ${[...seen].join(", ")}`);
            },
          );
        } finally {
          await browser.close();
          await srv.stop();
          rmSync(tmp, { recursive: true, force: true });
        }
      },
    ),
);
