// A practice certificate for a finished learning track. It states plainly that it is not an
// accredited qualification; it is a record of practice the learner can show a trainer or employer.
import { h } from "../lib/dom.mjs";
import { dateOnly, labName, localDay } from "../lib/format.mjs";
import { printNode } from "./report.mjs";

export function certificateNode({ name, track, date = localDay() }) {
  return h(
    "article",
    { class: "certificate" },
    h(
      "div",
      { class: "cert-border" },
      h("div", { class: "cert-kicker" }, "MAU Virtual Technology Lab"),
      h("h1", null, "Certificate of Practice"),
      h("p", null, "This records that"),
      h("div", { class: "cert-name" }, name),
      h("p", null, "has completed every step of the learning track"),
      h("div", { class: "cert-track" }, track.title),
      h(
        "p",
        { class: "cert-labs" },
        `${track.total} practical steps · ${track.labs.map(labName).join(", ")}`,
      ),
      h(
        "ol",
        { class: "cert-steps" },
        track.steps.map((s) => h("li", null, `${s.featureId} ${s.title}`)),
      ),
      h(
        "div",
        { class: "cert-foot" },
        h("div", null, `Issued ${dateOnly(date)}`),
        h("div", null, "Generated from the learner’s own lab records"),
      ),
      h(
        "p",
        { class: "cert-note" },
        "This is a practice record, not an accredited qualification. Assessment and certification are carried out by the college and its awarding bodies.",
      ),
    ),
  );
}

export const printCertificate = (data) => printNode(certificateNode(data));
