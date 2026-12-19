import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { dateTime } from "../lib/format.mjs";
import { jsonTree } from "../lib/result.mjs";
import { confirmDialog } from "../lib/modal.mjs";
import { setBusy } from "../lib/dom.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { pageHead } from "../components/ui.mjs";

export const title = "Help request";

export async function render(ctx) {
  let r = await api.help(ctx.params.id);
  const wrap = h("div", { class: "page narrow" });

  function draw() {
    const reply = h("textarea", {
      class: "textarea",
      id: "hr-text",
      rows: 4,
      maxlength: 2000,
      placeholder: "Add more detail or a follow-up question…",
      disabled: r.status === "closed",
    });
    const send = h(
      "button",
      {
        class: "btn primary",
        disabled: r.status === "closed",
        onClick: async () => {
          setBusy(send, true, "Sending…");
          try {
            r = await api.helpReply(r.id, reply.value);
            toastOk("Sent");
            draw();
          } catch (e) {
            toastFail("Not sent", e.message);
            setBusy(send, false);
          }
        },
      },
      "Send",
    );
    const close = h(
      "button",
      {
        class: "btn ghost",
        disabled: r.status === "closed",
        onClick: async () => {
          if (
            !(await confirmDialog({
              title: "Close this request?",
              message: "You can still read it afterwards, but cannot add to it.",
              confirmLabel: "Close request",
            }))
          )
            return;
          try {
            r = await api.helpClose(r.id);
            draw();
          } catch (e) {
            toastFail("Could not close", e.message);
          }
        },
      },
      "Mark as solved",
    );
    wrap.replaceChildren(
      pageHead({
        title: r.featureId ? `Question about ${r.featureId}` : "Question",
        crumbs: [{ label: "Help requests", href: "#/help-requests" }, { label: "Thread" }],
        actions: [
          r.featureId &&
            h("a", { class: "btn", href: `#/feature/${r.featureId}` }, "Open the feature"),
          close,
        ],
      }),
      h(
        "div",
        { class: "stack" },
        r.context &&
          h(
            "div",
            { class: "card" },
            h(
              "div",
              { class: "card-head" },
              h("h2", null, "Attached run"),
              h(
                "span",
                { class: ["badge", r.context.ok ? "ok" : "bad"] },
                r.context.ok ? "succeeded" : "failed",
              ),
              h("span", { class: "small mut" }, dateTime(r.context.at)),
            ),
            h(
              "div",
              { class: "card-body" },
              r.context.error && h("div", { class: "callout bad mb-3" }, r.context.error),
              jsonTree(r.context.input, { open: 1 }),
            ),
          ),
        ...r.messages.map((m) =>
          h(
            "div",
            {
              class: ["card"],
              style: {
                marginLeft: m.role === "trainer" ? "0" : "32px",
                marginRight: m.role === "trainer" ? "32px" : "0",
                borderLeft: `4px solid var(${m.role === "trainer" ? "--ok" : "--brand"})`,
              },
            },
            h(
              "div",
              { class: "card-body stack-sm" },
              h(
                "div",
                { class: "small mut" },
                `${m.role === "trainer" ? "Trainer" : "You"} · ${dateTime(m.at)}`,
              ),
              h("div", { style: { whiteSpace: "pre-wrap" } }, m.text),
            ),
          ),
        ),
        r.status === "closed"
          ? h("div", { class: "callout" }, "This request is closed.")
          : h(
              "div",
              { class: "card" },
              h(
                "div",
                { class: "card-body stack-sm" },
                h("label", { class: "label", for: "hr-text" }, "Reply"),
                reply,
                h("div", null, send),
              ),
            ),
      ),
    );
  }
  draw();
  return wrap;
}
