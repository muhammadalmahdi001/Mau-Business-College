import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { barChart, donut, heatmap, hourChart, lineChart, colourAt } from "../lib/charts.mjs";
import { labName, num } from "../lib/format.mjs";
import { pageHead, statCard, emptyState } from "../components/ui.mjs";

export const title = "Insights";

export async function render() {
  const [a, o] = await Promise.all([api.activity({ days: 140 }), api.overview()]);
  if (!o.stats.totalRuns)
    return h(
      "div",
      { class: "page narrow" },
      pageHead({ title: "Insights" }),
      emptyState({
        iconName: "bar-chart",
        title: "Nothing to chart yet",
        body: "Run a few features and your patterns show up here.",
        action: h("a", { class: "btn primary", href: "#/labs" }, "Browse labs"),
      }),
    );
  const peak = a.hours.indexOf(Math.max(...a.hours));
  const best = a.byLab[0];
  const card = (title2, node, sub) =>
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card-head" },
        h("h2", null, title2),
        sub && h("span", { class: "small mut" }, sub),
      ),
      h("div", { class: "card-body" }, node),
    );
  const labSeg = a.byLab
    .slice(0, 8)
    .map((x, i) => ({ label: labName(x.lab), value: x.runs, colour: colourAt(i) }));
  return h(
    "div",
    { class: "page" },
    pageHead({ title: "Insights", sub: "Patterns in how you practise." }),
    h(
      "div",
      { class: "grid cols-4 mb-4" },
      statCard({ label: "Active days", value: a.activeDays, iconName: "calendar" }),
      statCard({
        label: "Current streak",
        value: `${a.streak.current} d`,
        sub: `Longest ${a.streak.longest} days`,
        iconName: "flame",
      }),
      statCard({
        label: "Busiest hour",
        value: `${String(peak).padStart(2, "0")}:00`,
        sub: `${a.hours[peak]} runs`,
        iconName: "clock",
      }),
      statCard({
        label: "Most used lab",
        value: best ? best.lab.replace(/LAB$/, "") : "–",
        sub: best ? `${best.runs} runs` : "",
        iconName: "flask",
      }),
    ),
    h(
      "div",
      { class: "grid cols-2" },
      h(
        "div",
        { style: { gridColumn: "1 / -1" } },
        card("Daily activity", heatmap(a.grid), "last 20 weeks"),
      ),
      card(
        "Runs per week",
        barChart({
          data: a.weekly.map((w) => ({ label: w.week.slice(5), value: w.runs })),
          label: "Runs per week",
        }),
        "last 12 weeks",
      ),
      card(
        "Study minutes",
        lineChart({
          series: [
            { name: "Minutes", values: a.timeDays.map((d) => d.minutes), colour: "var(--chart-3)" },
          ],
          labels: a.timeDays.map((d) => d.day.slice(8)),
          area: true,
          label: "Minutes studied per day",
        }),
        "last 14 days",
      ),
      card(
        "Where your runs go",
        h(
          "div",
          { class: "row" },
          donut({
            segments: labSeg,
            size: 170,
            thickness: 26,
            centre: { main: num(a.byLab.reduce((n, x) => n + x.runs, 0)), sub: "runs" },
          }),
          h(
            "div",
            { class: "legend", style: { flexDirection: "column" } },
            labSeg.map((s) =>
              h(
                "span",
                null,
                h("i", { style: { background: s.colour } }),
                `${s.label}: ${s.value}`,
              ),
            ),
          ),
        ),
      ),
      card("Time of day", hourChart(a.hours), "runs by hour (your local time)"),
    ),
  );
}
