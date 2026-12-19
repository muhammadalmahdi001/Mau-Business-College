import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { donut, ring } from "../lib/charts.mjs";
import { dateOnly, num } from "../lib/format.mjs";
import { pageHead, levelPill, progressBar } from "../components/ui.mjs";

export const title = "Achievements";
const TIER_ORDER = ["bronze", "silver", "gold", "platinum"];

export async function render() {
  const d = await api.achievements();
  let filter = "all";
  const grid = h("div", { class: "grid cols-3" });
  const chips = h("div", { class: "chips mb-4" });
  const unlocked = d.achievements.filter((a) => a.unlocked).length;

  function draw() {
    chips.replaceChildren(
      ...[
        ["all", "All"],
        ["unlocked", `Unlocked (${unlocked})`],
        ["locked", `Locked (${d.achievements.length - unlocked})`],
      ].map(([k, l]) =>
        h(
          "button",
          {
            class: "chip",
            "aria-pressed": String(filter === k),
            onClick: () => {
              filter = k;
              draw();
            },
          },
          l,
        ),
      ),
    );
    const list = d.achievements
      .filter((a) => filter === "all" || (filter === "unlocked") === a.unlocked)
      .sort(
        (a, b) =>
          Number(b.unlocked) - Number(a.unlocked) ||
          TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier),
      );
    grid.replaceChildren(
      ...list.map((a) =>
        h(
          "div",
          { class: ["card", "ach", a.tier, a.unlocked && "unlocked"] },
          h("div", { class: "medal" }, icon(a.unlocked ? "award" : "lock")),
          h(
            "div",
            null,
            h("div", { style: { fontWeight: 650 } }, a.title),
            h("div", { class: "small mut-2" }, a.description),
            h(
              "div",
              { class: "small mut mt-2" },
              a.unlocked
                ? `Unlocked ${a.unlockedAt ? dateOnly(a.unlockedAt.slice(0, 10)) : ""}${a.bonusXp ? ` · +${a.bonusXp} XP` : ""}`
                : `${a.tier}${a.bonusXp ? ` · +${a.bonusXp} XP` : ""}`,
            ),
          ),
        ),
      ),
    );
  }
  draw();

  const parts = [
    ["First runs", d.xpParts.firstRuns],
    ["Return visits", d.xpParts.repeats],
    ["Tracks", d.xpParts.tracks],
    ["Tasks", d.xpParts.tasks],
    ["Reviews", d.xpParts.reviews],
    ["Achievements", d.xpParts.achievements],
  ].filter(([, v]) => v > 0);
  const lv = d.level;
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Achievements",
      sub: "Small, honest milestones. Everything here is computed from what you have actually done.",
    }),
    h(
      "div",
      { class: "grid cols-2 mb-4" },
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-body row" },
          ring({
            pct: lv.pct,
            size: 100,
            thickness: 11,
            label: "Level progress",
            sub: `L${lv.level}`,
          }),
          h(
            "div",
            { style: { flex: 1, minWidth: "180px" } },
            levelPill(lv),
            h("div", { class: "stat-value mt-2" }, `${num(d.xp)} XP`),
            h(
              "div",
              { class: "small mut-2" },
              `${num(lv.next - d.xp)} XP to level ${lv.level + 1}`,
            ),
            progressBar(lv.pct, { cls: "thin accent", label: "XP to next level" }),
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Where your XP came from")),
        h(
          "div",
          { class: "card-body row" },
          parts.length
            ? [
                donut({
                  segments: parts.map(([label, value]) => ({ label, value })),
                  size: 140,
                  thickness: 22,
                  centre: { main: num(d.xp), sub: "XP" },
                }),
                h(
                  "div",
                  { class: "legend", style: { flexDirection: "column" } },
                  parts.map(([l, v], i) =>
                    h(
                      "span",
                      null,
                      h("i", { style: { background: `var(--chart-${(i % 8) + 1})` } }),
                      `${l}: ${num(v)}`,
                    ),
                  ),
                ),
              ]
            : h("span", { class: "mut" }, "Run a feature to earn your first XP."),
        ),
      ),
    ),
    chips,
    grid,
  );
}
