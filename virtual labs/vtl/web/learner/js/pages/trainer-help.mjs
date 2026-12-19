import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { dateTime, relTime } from "../lib/format.mjs";
import { jsonTree } from "../lib/result.mjs";
import { setBusy } from "../lib/dom.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Help queue";

export async function render() {
  if (!["trainer", "admin"].includes(app.get().user?.role))
    return h(
      "div",
      { class: "page narrow" },
      emptyState({ iconName: "lock", title: "Trainers only" }),
    );
  let status = "open";
  let list = [];
  let current = null;
  const left = h("div", { class: "card" });
  const right = h("div");
  const chips = h("div", { class: "chips mb-3" });

  async function load() {
    list = (await api.trainerHelp(status)).requests;
    drawList();
  }
  async function openThread(id) {
    current = await api.help(id);
    drawThread();
  }

  function drawList() {
    chips.replaceChildren(
      ...[
        ["open", "Waiting"],
        ["answered", "Answered"],
        ["all", "All"],
      ].map(([k, l]) =>
        h(
          "button",
          {
            class: "chip",
            "aria-pressed": String(status === k),
            onClick: () => {
              status = k;
              load();
            },
          },
          l,
        ),
      ),
    );
    left.replaceChildren(
      ...(list.length
        ? [
            h(
              "ul",
              { class: "list" },
              list.map((r) =>
                h(
                  "li",
                  {
                    class: "list-item",
                    tabindex: 0,
                    role: "button",
                    style: {
                      cursor: "pointer",
                      ...(current?.id === r.id ? { background: "var(--brand-soft)" } : {}),
                    },
                    onClick: () => openThread(r.id),
                    onKeydown: (e) => {
                      if (e.key === "Enter") openThread(r.id);
                    },
                  },
                  h(
                    "div",
                    { class: "grow" },
                    h("div", { class: "title truncate" }, r.question),
                    h(
                      "div",
                      { class: "meta" },
                      `${r.learnerName} · ${r.featureId || "general"} · ${relTime(r.updatedAt)}`,
                    ),
                  ),
                  h(
                    "span",
                    {
                      class: [
                        "badge",
                        r.status === "open" ? "info" : r.status === "answered" ? "ok" : "",
                      ],
                    },
                    r.status,
                  ),
                ),
              ),
            ),
          ]
        : [
            emptyState({
              iconName: "check-circle",
              title: status === "open" ? "Queue is clear" : "Nothing here",
            }),
          ]),
    );
  }

  function drawThread() {
    const r = current;
    const reply = h("textarea", {
      class: "textarea",
      rows: 4,
      "aria-label": "Reply",
      placeholder: "Reply to the learner…",
      maxlength: 3000,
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
            current = await api.trainerReply(r.id, reply.value);
            toastOk("Reply sent");
            await load();
            drawThread();
          } catch (e) {
            toastFail("Not sent", e.message);
            setBusy(send, false);
          }
        },
      },
      "Send reply",
    );
    right.replaceChildren(
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "row between" },
          h("h2", null, `${r.learnerName}${r.featureId ? ` · ${r.featureId}` : ""}`),
          r.featureId &&
            h("a", { class: "btn sm", href: `#/feature/${r.featureId}` }, "Open feature"),
        ),
        r.context &&
          h(
            "div",
            { class: "card" },
            h(
              "div",
              { class: "card-head" },
              h("h3", null, "Attached run"),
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
              class: "card",
              style: { borderLeft: `4px solid var(${m.role === "trainer" ? "--ok" : "--brand"})` },
            },
            h(
              "div",
              { class: "card-body stack-sm" },
              h(
                "div",
                { class: "small mut" },
                `${m.role === "trainer" ? "Trainer" : r.learnerName} · ${dateTime(m.at)}`,
              ),
              h("div", { style: { whiteSpace: "pre-wrap" } }, m.text),
            ),
          ),
        ),
        r.status === "closed"
          ? h("div", { class: "callout" }, "The learner closed this request.")
          : h(
              "div",
              { class: "card" },
              h("div", { class: "card-body stack-sm" }, reply, h("div", null, send)),
            ),
      ),
    );
  }

  await load();
  right.append(
    emptyState({
      iconName: "inbox",
      title: "Pick a question",
      body: "Open one from the list to read it and reply.",
    }),
  );
  return h(
    "div",
    { class: "page wide" },
    pageHead({
      title: "Help queue",
      sub: "Learner questions, oldest first. Every trainer sees the same queue.",
    }),
    chips,
    h("div", { class: "grid cols-side-main" }, left, right),
  );
}
