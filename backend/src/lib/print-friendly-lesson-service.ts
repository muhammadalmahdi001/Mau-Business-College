// A43 CNT051 — print-friendly lesson view: a clean page with links spelled out, media removed and page margins set, returned as HTML that opens straight in the print dialog.
import { printableHtml } from "./a43-cnt-rules.js";
import { gather } from "./content-export-service.js";
import { mustSeeLesson, settingOf, fail, type Actor } from "./a43-kit.js";
export async function page(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  if (s?.licence === "ALL-RIGHTS-RESERVED" && actor.role === "STUDENT")
    fail(403, "This lesson's licence does not allow printing.");
  const l = await gather(lessonId);
  const html = printableHtml(l).replace(
    "</body>",
    `<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script></body>`,
  );
  return { html, title: l.title };
}
