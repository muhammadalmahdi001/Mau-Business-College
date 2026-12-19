// Streak calendar: a month at a time with active days, rest days and today. Rest days can be
// toggled from two days ago to a week ahead, four per month; they protect a streak without erasing it.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { addDay, dayName, localDay } from "../lib/format.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { pageHead, statCard } from "../components/ui.mjs";

export const title = "Streak calendar";
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export async function render() {
  const [o, c, a] = await Promise.all([
    api.overview(),
    api.challenge(),
    api.activity({ days: 400 }),
  ]);
  const today = localDay();
  const counts = new Map(a.grid.map((g) => [g.day, g.count]));
  const doneDays = new Map(c.recent.map((r) => [r.day, r.done]));
  let rest = new Set(c.restDays);
  let [y, m] = today.split("-").map(Number);
  const wrap = h("div", { class: "page narrow" });
  const span = (day) =>
    Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);

  async function toggle(day) {
    const on = !rest.has(day);
    try {
      const r = await api.setRest(day, on);
      rest = new Set(r.restDays);
      toastOk(on ? "Rest day set" : "Rest day removed");
      draw();
    } catch (e) {
      toastFail("Could not change it", e.message);
    }
  }

  function cell(day) {
    const n = counts.get(day) || 0;
    const isRest = rest.has(day);
    const canToggle = span(day) >= -2 && span(day) <= 7 && n === 0;
    const label = `${day}: ${n ? `${n} run${n === 1 ? "" : "s"}` : isRest ? "rest day" : "no activity"}${doneDays.get(day) ? ", challenge done" : ""}`;
    return h(
      "button",
      {
        class: ["day-col"],
        style: {
          minHeight: "64px",
          alignItems: "flex-start",
          padding: "6px",
          cursor: canToggle ? "pointer" : "default",
          textAlign: "left",
          background: n
            ? `var(--heat-${Math.min(4, Math.max(1, Math.ceil(n / 3)))})`
            : isRest
              ? "var(--info-soft)"
              : "var(--surface)",
          color: n ? "#fff" : "inherit",
          ...(day === today ? { outline: "2px solid var(--brand)" } : {}),
        },
        "aria-label": label,
        title: label,
        disabled: !canToggle && !isRest,
        onClick: () => {
          if (canToggle || isRest) toggle(day);
        },
      },
      h("span", { style: { fontWeight: 650 } }, Number(day.slice(8))),
      isRest && !n && icon("moon", { size: 14 }),
      doneDays.get(day) && h("span", { title: "Challenge done" }, "★"),
      n ? h("span", { class: "small" }, `${n}`) : null,
    );
  }

  function draw() {
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
    const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const days = Array.from(
      { length: len },
      (_, i) => `${y}-${String(m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`,
    );
    const restThisMonth = [...rest].filter((d) => d.startsWith(first.slice(0, 7))).length;
    wrap.replaceChildren(
      pageHead({
        title: "Streak calendar",
        sub: "Your active days and the rest days that protect your streak.",
      }),
      h(
        "div",
        { class: "grid cols-3 mb-4" },
        statCard({
          label: "Current streak",
          value: `${o.stats.streak.current} d`,
          iconName: "flame",
        }),
        statCard({
          label: "Longest streak",
          value: `${o.stats.streak.longest} d`,
          iconName: "trophy",
        }),
        statCard({
          label: "Rest days this month",
          value: `${restThisMonth} / 4`,
          iconName: "moon",
        }),
      ),
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-head" },
          h(
            "div",
            { class: "btn-group" },
            h(
              "button",
              {
                class: "btn",
                "aria-label": "Previous month",
                onClick: () => {
                  m--;
                  if (m < 1) {
                    m = 12;
                    y--;
                  }
                  draw();
                },
              },
              icon("chevron-left", { size: 14 }),
            ),
            h(
              "button",
              {
                class: "btn",
                onClick: () => {
                  [y, m] = today.split("-").map(Number);
                  draw();
                },
              },
              "Today",
            ),
            h(
              "button",
              {
                class: "btn",
                "aria-label": "Next month",
                onClick: () => {
                  m++;
                  if (m > 12) {
                    m = 1;
                    y++;
                  }
                  draw();
                },
              },
              icon("chevron-right", { size: 14 }),
            ),
          ),
          h("h2", null, `${MONTHS[m - 1]} ${y}`),
        ),
        h(
          "div",
          { class: "card-body" },
          h(
            "div",
            { class: "week-grid mb-2", "aria-hidden": "true" },
            [1, 2, 3, 4, 5, 6, 0].map((d) => h("div", { class: "small mut center" }, dayName(d))),
          ),
          h(
            "div",
            { class: "week-grid", style: { gridAutoRows: "minmax(64px, auto)" } },
            ...Array.from({ length: lead }, () => h("div")),
            ...days.map(cell),
          ),
        ),
      ),
      h(
        "div",
        { class: "callout mt-4" },
        h("strong", null, "How rest days work"),
        "Tap an empty day from two days ago to a week ahead to mark it as a rest day. It will not break your streak and it does not add to it. You can take four a month. A day with real activity is always just an active day.",
      ),
    );
  }
  draw();
  return wrap;
}
