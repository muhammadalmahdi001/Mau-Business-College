import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { relTime } from "../lib/format.mjs";
import { navigate } from "../lib/router.mjs";
import { fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Inbox";
const ICONS = {
  achievement: "award",
  task: "clipboard",
  feedback: "edit",
  deadline: "clock",
  review: "check-circle",
  digest: "bar-chart",
};

export async function render() {
  let data = await api.notifications({ limit: 100 });
  let onlyUnread = false;
  const list = h("div", { class: "card" });
  const wrap = h("div", { class: "page narrow" });

  async function markAll() {
    try {
      await api.markRead("all");
      data.items.forEach((n) => {
        n.read = true;
      });
      data.unread = 0;
      app.set({ unread: 0 });
      draw();
    } catch (e) {
      toastFail("Could not update", e.message);
    }
  }
  async function open(n) {
    if (!n.read) {
      try {
        await api.markRead([n.id]);
        n.read = true;
        data.unread = Math.max(0, data.unread - 1);
        app.set({ unread: data.unread });
      } catch {
        /* keep going */
      }
    }
    if (n.link) navigate(n.link.replace(/^#/, ""));
    else draw();
  }
  async function remove(n, e) {
    e.stopPropagation();
    try {
      await api.deleteNotification(n.id);
      data.items = data.items.filter((x) => x.id !== n.id);
      if (!n.read) {
        data.unread = Math.max(0, data.unread - 1);
        app.set({ unread: data.unread });
      }
      draw();
    } catch (er) {
      toastFail("Could not delete", er.message);
    }
  }
  function draw() {
    const items = data.items.filter((n) => !onlyUnread || !n.read);
    list.replaceChildren(
      ...(items.length
        ? items.map((n) =>
            h(
              "div",
              {
                class: ["notif", !n.read && "unread"],
                role: "button",
                tabindex: 0,
                onClick: () => open(n),
                onKeydown: (e) => {
                  if (e.key === "Enter") open(n);
                },
              },
              h("div", { class: "ico" }, icon(ICONS[n.type] || "bell")),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h("div", { style: { fontWeight: n.read ? 500 : 700 } }, n.title),
                n.body && h("div", { class: "small mut-2" }, n.body),
                h("div", { class: "small mut" }, relTime(n.at)),
              ),
              h(
                "button",
                {
                  class: "btn sm icon ghost",
                  "aria-label": "Delete notification",
                  onClick: (e) => remove(n, e),
                },
                icon("x", { size: 14 }),
              ),
            ),
          )
        : [
            emptyState({
              iconName: "bell",
              title: onlyUnread ? "No unread notifications" : "Your inbox is empty",
              body: "Task assignments, trainer feedback, deadlines and achievements show up here.",
            }),
          ]),
    );
    wrap.replaceChildren(
      pageHead({
        title: "Inbox",
        sub: data.unread ? `${data.unread} unread` : "All caught up",
        actions: [
          h(
            "div",
            { class: "btn-group" },
            h(
              "button",
              {
                class: "btn",
                "aria-pressed": String(!onlyUnread),
                onClick: () => {
                  onlyUnread = false;
                  draw();
                },
              },
              "All",
            ),
            h(
              "button",
              {
                class: "btn",
                "aria-pressed": String(onlyUnread),
                onClick: () => {
                  onlyUnread = true;
                  draw();
                },
              },
              "Unread",
            ),
          ),
          h(
            "button",
            { class: "btn", disabled: !data.unread, onClick: markAll },
            icon("check", { size: 14 }),
            "Mark all read",
          ),
        ],
      }),
      list,
    );
  }
  draw();
  return wrap;
}
