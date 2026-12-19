import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { relTime } from "../lib/format.mjs";
import { t } from "../lib/i18n.mjs";
import { openModal } from "../lib/modal.mjs";
import { navigate } from "../lib/router.mjs";
import { ok as toastOk } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Help requests";

const STATUS = {
  open: ["info", "Waiting for a trainer"],
  answered: ["ok", "Answered"],
  closed: ["", "Closed"],
};

/** Dialog used here and from the workbench: ask a trainer, optionally attaching a run's inputs. */
export function askHelpDialog({ featureId = "", runId = null, hint = "" } = {}) {
  const fIn = h("input", {
    class: "input",
    id: "hq-feat",
    value: featureId,
    placeholder: "IPL-003 (optional)",
    pattern: "[A-Za-z]+-\\d+",
  });
  const q = h(
    "textarea",
    {
      class: "textarea",
      id: "hq-text",
      rows: 6,
      maxlength: 2000,
      placeholder: "What are you trying to do, what did you expect, and what happened instead?",
    },
    hint,
  );
  const attach = h("input", { type: "checkbox", id: "hq-attach", checked: true });
  const err = h("div", { class: "field-error", role: "alert" });
  return new Promise((resolve) => {
    openModal({
      title: t("help.ask"),
      wide: true,
      onClose: (r) => resolve(r || null),
      body: h(
        "div",
        null,
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "hq-feat" }, "Feature"),
          fIn,
        ),
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "hq-text" }, "Your question"),
          q,
          h(
            "div",
            { class: "hint" },
            "A trainer will answer here. Do not include passwords or other people’s personal details.",
          ),
        ),
        (featureId || runId) &&
          h(
            "label",
            { class: "switch" },
            attach,
            h("span", { class: "track" }),
            h(
              "span",
              null,
              runId ? "Attach the inputs of this run" : "Attach the inputs of my latest run",
            ),
          ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Send to trainer",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            try {
              const body = {
                question: q.value,
                featureId: fIn.value.trim().toUpperCase() || undefined,
              };
              if (runId && attach.checked) body.runId = runId;
              else if (attach.checked && body.featureId) body.attachLast = true;
              const r = await api.askHelp(body);
              toastOk("Sent", "You will get a notification when a trainer replies.");
              close(r);
            } catch (ex) {
              err.textContent = ex.message;
            }
            return false;
          },
        },
      ],
    });
  });
}

export async function render() {
  let { requests } = await api.helpList();
  const wrap = h("div", { class: "page narrow" });
  async function ask() {
    const r = await askHelpDialog();
    if (r) navigate(`/help-requests/${r.id}`);
  }
  const row = (r) =>
    h(
      "a",
      { class: "list-item", href: `#/help-requests/${r.id}` },
      h("span", { class: ["badge", STATUS[r.status][0], "dot"] }, STATUS[r.status][1]),
      h(
        "div",
        { class: "grow" },
        h("div", { class: "title truncate" }, r.question),
        h(
          "div",
          { class: "meta" },
          `${r.featureId ? `${r.featureId} · ` : ""}${r.messages} message${r.messages === 1 ? "" : "s"} · ${relTime(r.updatedAt)}`,
        ),
      ),
      r.status === "answered" && h("span", { class: "badge accent" }, "New reply"),
    );
  wrap.append(
    pageHead({
      title: t("help.title"),
      sub: "Ask a trainer when you are stuck. Answers appear here and in your inbox.",
      actions: [
        h(
          "button",
          { class: "btn primary", onClick: ask },
          icon("plus", { size: 14 }),
          t("help.ask"),
        ),
      ],
    }),
    requests.length
      ? h("div", { class: "card" }, h("ul", { class: "list" }, requests.map(row)))
      : emptyState({
          iconName: "help",
          title: "No questions yet",
          body: "When you get stuck on a feature, ask here and attach the inputs you used so the trainer can see what you saw.",
          action: h("button", { class: "btn primary", onClick: ask }, t("help.ask")),
        }),
  );
  return wrap;
}
