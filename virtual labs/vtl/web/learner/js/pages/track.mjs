import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { labName } from "../lib/format.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { pageHead, progressBar } from "../components/ui.mjs";
import { ring } from "../lib/charts.mjs";
import { printCertificate } from "../components/certificate.mjs";
import { app } from "../lib/store.mjs";

export const title = (ctx) => `Track ${ctx.params.id}`;

export async function render(ctx) {
  const t = await api.track(ctx.params.id);
  const next = t.steps.find((s) => !s.done);
  const enrol = h(
    "button",
    {
      class: ["btn", t.enrolled && "primary"],
      onClick: async () => {
        try {
          await api.enrol(t.id, !t.enrolled);
          t.enrolled = !t.enrolled;
          enrol.textContent = t.enrolled ? "Following" : "Follow this track";
          toastOk(t.enrolled ? "Following this track" : "Stopped following");
        } catch (e) {
          toastFail("Could not update", e.message);
        }
      },
    },
    t.enrolled ? "Following" : "Follow this track",
  );
  const steps = h(
    "ol",
    { class: "steps" },
    t.steps.map((s, i) =>
      h(
        "li",
        { class: ["step", s.done && "done", next && next.index === s.index && "next"] },
        h("div", { class: "dot" }, s.done ? icon("check") : i + 1),
        h(
          "div",
          null,
          h(
            "a",
            { href: `#/feature/${s.featureId}`, style: { fontWeight: 650 } },
            h("span", { class: "mono" }, s.featureId),
            ` ${s.title}`,
          ),
          h("div", { class: "small mut-2" }, s.objective),
          s.tryThis &&
            h(
              "div",
              { class: "small", style: { marginTop: "2px" } },
              h("strong", null, "Try this: "),
              s.tryThis,
            ),
          h(
            "div",
            { class: "small mut" },
            `${labName(s.lab)}${s.minRuns > 1 ? ` · ${s.runs}/${s.minRuns} runs` : ""}`,
          ),
        ),
        h(
          "a",
          {
            class: ["btn sm", next && next.index === s.index && "primary"],
            href: `#/feature/${s.featureId}`,
          },
          s.done ? "Practise again" : "Open",
          icon("arrow-right", { size: 14 }),
        ),
      ),
    ),
  );
  return h(
    "div",
    { class: "page narrow" },
    pageHead({
      title: t.title,
      sub: t.blurb,
      crumbs: [{ label: "Tracks", href: "#/tracks" }, { label: t.title }],
      actions: [
        enrol,
        t.complete &&
          h(
            "button",
            {
              class: "btn",
              onClick: () =>
                printCertificate({
                  name: app.get().profile?.displayName || app.get().user.name,
                  track: t,
                }),
            },
            icon("award", { size: 14 }),
            "Practice certificate",
          ),
        next &&
          h(
            "a",
            { class: "btn primary", href: `#/feature/${next.featureId}` },
            icon("play", { size: 14 }),
            `Continue: ${next.featureId}`,
          ),
      ],
    }),
    h(
      "div",
      { class: "card mb-4" },
      h(
        "div",
        { class: "card-body row" },
        ring({
          pct: t.pct,
          size: 84,
          thickness: 9,
          colour: t.complete ? "var(--ok)" : "var(--brand)",
          label: "Track progress",
        }),
        h(
          "div",
          { class: "grow", style: { flex: 1, minWidth: "200px" } },
          h(
            "div",
            { style: { fontWeight: 650 } },
            t.complete ? "Track complete. Well done." : `${t.done} of ${t.total} steps done`,
          ),
          h(
            "div",
            { class: "small mut-2" },
            `About ${t.hours} hours of practice · ${t.labs.map(labName).join(", ")}`,
          ),
          progressBar(t.pct, { cls: "thin", label: "Progress" }),
        ),
      ),
    ),
    t.primer &&
      h(
        "div",
        { class: "card mb-4" },
        h("div", { class: "card-head" }, h("h2", null, "Before you start")),
        h(
          "div",
          { class: "card-body stack-sm" },
          h("p", { style: { margin: 0 } }, t.primer.why),
          h("h4", null, "Key ideas"),
          h(
            "ul",
            { style: { margin: 0 } },
            t.primer.ideas.map((i) => h("li", null, i)),
          ),
          h("div", { class: "callout warn" }, h("strong", null, "A common slip"), t.primer.watch),
        ),
      ),
    h("div", { class: "card" }, h("div", { class: "card-body" }, steps)),
  );
}
