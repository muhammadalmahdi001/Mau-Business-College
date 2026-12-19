// Small reusable building blocks shared by pages.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { ring } from "../lib/charts.mjs";
import { num } from "../lib/format.mjs";

export const statCard = ({ label, value, sub, iconName, href }) => {
  const body = h(
    "div",
    { class: "stat" },
    h(
      "div",
      { class: "row-nowrap" },
      iconName && icon(iconName, { size: 16 }),
      h("span", { class: "stat-label" }, label),
    ),
    h("div", { class: "stat-value" }, typeof value === "number" ? num(value) : value),
    sub && h("div", { class: "stat-sub" }, sub),
  );
  return href ? h("a", { class: "card link", href }, body) : h("div", { class: "card" }, body);
};

export const progressBar = (pct, { cls = "", label } = {}) =>
  h(
    "div",
    {
      class: ["progress", cls],
      role: "progressbar",
      "aria-valuemin": 0,
      "aria-valuemax": 100,
      "aria-valuenow": Math.round(pct),
      "aria-label": label || "Progress",
    },
    h("div", { class: "bar", style: { width: `${Math.max(0, Math.min(100, pct))}%` } }),
  );

export const emptyState = ({ iconName = "inbox", title, body, action }) =>
  h(
    "div",
    { class: "empty" },
    icon(iconName),
    h("h3", null, title),
    body && h("p", null, body),
    action,
  );

export const skeleton = (lines = 3, height = 14) =>
  h(
    "div",
    { class: "stack-sm", "aria-hidden": "true" },
    Array.from({ length: lines }, (_, i) =>
      h("div", {
        class: "skeleton",
        style: { height: `${height}px`, width: `${100 - (i % 3) * 14}%` },
      }),
    ),
  );

export const pageSkeleton = () =>
  h(
    "div",
    { class: "page" },
    h("div", { class: "skeleton", style: { height: "30px", width: "40%", marginBottom: "20px" } }),
    h(
      "div",
      { class: "grid cols-4" },
      Array.from({ length: 4 }, () => h("div", { class: "skeleton", style: { height: "96px" } })),
    ),
    h("div", { class: "skeleton", style: { height: "260px", marginTop: "16px" } }),
  );

export const pageHead = ({ title, sub, actions, crumbs }) =>
  h(
    "div",
    null,
    crumbs &&
      h(
        "nav",
        { class: "crumbs", "aria-label": "Breadcrumb" },
        crumbs.map((c, i) => [
          i > 0 && icon("chevron-right", { size: 12 }),
          c.href
            ? h("a", { href: c.href }, c.label)
            : h("span", { "aria-current": "page" }, c.label),
        ]),
      ),
    h(
      "div",
      { class: "page-head" },
      h(
        "div",
        { class: "titles" },
        h("h1", { class: "page-title" }, title),
        sub && h("p", { class: "page-sub" }, sub),
      ),
      actions && h("div", { class: "page-actions" }, actions),
    ),
  );

export const tabs = (items, active, onSelect) => {
  const bar = h(
    "div",
    { class: "tabs", role: "tablist" },
    items.map((t) =>
      h(
        "button",
        {
          class: "tab",
          role: "tab",
          id: `tab-${t.id}`,
          "aria-selected": String(t.id === active),
          "aria-controls": `panel-${t.id}`,
          tabindex: t.id === active ? 0 : -1,
          onClick: () => onSelect(t.id),
          onKeydown: (e) => {
            const i = items.findIndex((x) => x.id === t.id);
            if (e.key === "ArrowRight") onSelect(items[(i + 1) % items.length].id);
            if (e.key === "ArrowLeft") onSelect(items[(i - 1 + items.length) % items.length].id);
          },
        },
        t.label,
        t.count !== undefined && t.count !== null && h("span", { class: "count mut" }, t.count),
      ),
    ),
  );
  return bar;
};

export const levelPill = (level) =>
  h(
    "span",
    { class: "level-pill", title: `${level.xp} XP` },
    h("span", { class: "lvl" }, level.level),
    `Level ${level.level}`,
  );

export const streakBadge = (streak) =>
  h(
    "span",
    { class: "streak", title: `Longest streak: ${streak.longest} days` },
    icon("flame"),
    `${streak.current} day${streak.current === 1 ? "" : "s"}`,
  );

export const ringStat = (pct, label, sub, colour) =>
  h(
    "div",
    { class: "row-nowrap" },
    ring({ pct, size: 72, thickness: 8, colour, label }),
    h(
      "div",
      null,
      h("div", { class: "stat-label" }, label),
      sub && h("div", { class: "small mut-2" }, sub),
    ),
  );

export const featureLink = (id, title) =>
  h("a", { href: `#/feature/${id}` }, h("span", { class: "mono" }, id), title ? ` ${title}` : "");

export const statusBadge = (s) => {
  const map = {
    assigned: ["info", "Assigned"],
    started: ["brand", "In progress"],
    submitted: ["warn", "Awaiting review"],
    revise: ["bad", "Revision requested"],
    accepted: ["ok", "Accepted"],
  };
  const [cls, text] = map[s] || ["", s];
  return h("span", { class: ["badge", cls, "dot"] }, text);
};
