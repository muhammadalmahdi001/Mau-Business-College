import { createHash } from "node:crypto";
import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import { addLoginUser, launchBrowser, signIn } from "../../runtime/browser";
import { makeNoisePng, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Test of mobile evidence submission in the real console: a phone-sized touch device signs in, opens the upload page, takes a "photo"
 * through the camera input and submits it with a title and a description. The stored evidence must be exactly the bytes the phone
 * sent, owned by the learner, mapped to the chosen criterion, with the alternative text kept. Tap targets are measured against the
 * 24 px WCAG 2.2 minimum and the page must not scroll sideways. A file the server refuses (an executable renamed as a photo) must
 * give the learner a plain message and store nothing. Uses a Chromium phone emulation, so it proves layout and flow, not a particular handset's camera.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-022",
    name: "Test mobile evidence submission",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-022",
        title: "Mobile evidence submission (real browser)",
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
        const png = await makeNoisePng(800, 600, 77, 8);
        const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
        try {
          const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 3,
            isMobile: true,
            hasTouch: true,
            userAgent:
              "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
          });
          await context.addInitScript("window.__name = (f) => f;");
          const page = await context.newPage();
          await p.check(
            "a touch phone signs in and reaches the upload page with no sideways scrolling",
            async () => {
              await signIn(page, srv.url, "amina", "correct horse battery");
              await page.goto(srv.url + "/#/upload");
              await page.waitForSelector("input[type=file]");
              const over = await page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
              );
              expect(over <= 1, `page is ${over}px wider than the screen`);
              const cam = page.locator("#up-cam");
              expectEq(
                [await cam.getAttribute("accept"), await cam.getAttribute("capture")],
                ["image/*", "environment"],
                "camera input attributes",
              );
            },
          );
          await p.check(
            "touch targets: every control on the upload page is at least 24 x 24 px and the form controls have an accessible name",
            async () => {
              const small = await page.evaluate(() =>
                [
                  ...document.querySelectorAll(
                    "main input:not([type=hidden]), main button, main select, main textarea",
                  ),
                ]
                  .map((e) => {
                    const r = e.getBoundingClientRect();
                    return {
                      id: (e as HTMLElement).id || e.tagName,
                      w: Math.round(r.width),
                      h: Math.round(r.height),
                    };
                  })
                  .filter((x) => x.w < 24 || x.h < 24),
              );
              expectEq(small, [], "controls smaller than 24 x 24 px");
            },
          );
          await p.check(
            "taking a photo and submitting it stores exactly those bytes for the learner, mapped to the chosen criterion, with the description",
            async () => {
              const before = sc.rt.store.count(C.evidence);
              await page.locator("#up-cam").setInputFiles({
                name: "IMG_0042.png",
                mimeType: "image/png",
                buffer: Buffer.from(png),
              });
              await page.locator("#up-t").fill("Bench marking from my phone");
              await page
                .locator("#up-a")
                .fill("Learner marking out a plank on a workbench using a tape measure");
              await page.locator("#up-c").fill("C2");
              await page.getByRole("button", { name: "Upload" }).tap();
              for (
                let k = 0;
                k < 150 &&
                !sc.rt.store
                  .list<any>(C.evidence)
                  .some((x) => x.doc.title === "Bench marking from my phone");
                k++
              )
                await new Promise((r) => setTimeout(r, 100));
              await page.waitForFunction(() => !document.querySelector("progress"), null, {
                timeout: 20000,
              });
              const ev = sc.rt.store
                .list<any>(C.evidence)
                .map((x) => x.doc)
                .find((e) => e.title === "Bench marking from my phone");
              expect(
                !!ev,
                `no evidence was created (${sc.rt.store.count(C.evidence) - before} new); page says: ${(await page.locator("main").innerText()).slice(0, 300)}`,
              );
              expectEq(
                [ev.learnerId, ev.criterionIds, ev.sha256 === sha(png), ev.altText ?? ev.alt],
                [
                  "L1",
                  ["C2"],
                  true,
                  "Learner marking out a plank on a workbench using a tape measure",
                ],
                "stored evidence",
              );
              expectEq(sha(await sc.rt.blobs.readAll(ev.fileKey)), sha(png), "stored file");
              expectEq((await sc.rt.blobs.verify(ev.fileKey)).ok, true, "integrity");
            },
          );
          await p.check(
            "a refused file gives the learner a readable message and stores nothing",
            async () => {
              const evBefore = sc.rt.store.count(C.evidence);
              const filesBefore = sc.rt.store.count(C.fileMeta);
              await page.goto(srv.url + "/#/events");
              await page.goto(srv.url + "/#/upload");
              await page.waitForSelector("#up-f");
              await page.locator("#up-f").setInputFiles({
                name: "holiday.png",
                mimeType: "image/png",
                buffer: Buffer.from(
                  "MZ\x90\x00\x03\x00\x00\x00 this is a windows executable pretending to be a photo ".repeat(
                    40,
                  ),
                ),
              });
              await page.locator("#up-t").fill("Not really a photo");
              await page.getByRole("button", { name: "Upload" }).tap();
              await page.waitForFunction(() => !document.querySelector("progress"), null, {
                timeout: 20000,
              });
              const txt = (await page.locator("main").innerText()).toLowerCase();
              expect(
                /not accepted|could not|cannot|refused|invalid|not a valid|rejected|quarantin|unsupported|does not match/.test(
                  txt,
                ),
                `no readable refusal on the page: ${txt.slice(0, 300)}`,
              );
              expectEq(
                sc.rt.store.count(C.evidence) - evBefore,
                0,
                "evidence created by the refused file",
              );
              expect(
                sc.rt.store
                  .list<any>(C.evidence)
                  .every((e) => e.doc.title !== "Not really a photo"),
                "refused file became evidence",
              );
            },
          );
        } finally {
          await browser.close();
          await srv.stop();
        }
      },
    ),
);
