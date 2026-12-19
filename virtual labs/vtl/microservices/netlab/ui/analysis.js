// Analysis dock: whole-network reviews that run on a copy of the project and never change it (apart from applying compliance fixes).
import {
  h,
  get,
  post,
  mount,
  field,
  badge,
  callout,
  table,
  fmt,
  kv,
  barList,
  attempt,
  describeError,
  empty,
  dialog,
  confirmDialog,
  segmented,
  ApiError,
  toast,
  card,
} from "./kit.js";
import { sevKind } from "./netutil.js";

const SECTIONS = [
  ["health", "Health"],
  ["ipam", "Addressing"],
  ["lint", "Config review"],
  ["redundancy", "Single points of failure"],
  ["reach", "Reachability"],
  ["failure", "What if…"],
  ["capacity", "Capacity"],
  ["compliance", "Compliance"],
];

/** Heavy analyses are rate limited by the service; show a calm retry message instead of a red error. */
async function heavy(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 429)
      throw new Error(
        "The lab service limits how often these analyses run. Wait a few seconds and try again.",
      );
    throw e;
  }
}

export function analysisPanel(ctx) {
  const root = h("div", { class: "stack" });
  const nav = h("div");
  const body = h("div");
  root.append(nav, body);
  let section = "health";
  let ticket = 0;
  const base = () => `/projects/${ctx.projectId()}`;

  function drawNav() {
    mount(
      nav,
      segmented(SECTIONS, section, (k) => {
        section = k;
        ctx.canvas.setLinkNotes(null);
        ctx.canvas.setNodeNotes(null);
        ctx.canvas.setPath(null);
        drawNav();
        run();
      }),
    );
  }

  async function run() {
    const mine = ++ticket;
    mount(body, h("p", { class: "muted" }, "Analysing a copy of your network…"));
    try {
      const node = await sections[section]();
      if (mine === ticket) mount(body, node);
    } catch (e) {
      if (mine === ticket)
        mount(
          body,
          h(
            "div",
            { class: "stack" },
            callout("warn", describeError(e)),
            h(
              "div",
              null,
              h("button", { class: "btn sm", type: "button", onclick: run }, "Try again"),
            ),
          ),
        );
    }
  }

  const sections = { health, ipam, lint, redundancy, reach, failure, capacity, compliance };

  // ---------------------------------------------------------------- health
  async function health() {
    const r = await get(`${base()}/analysis/health`);
    const kind = r.score >= 85 ? "good" : r.score >= 60 ? "warn" : "bad";
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row", style: { gap: "18px" } },
        scoreRing(r.score, r.grade),
        h(
          "div",
          { class: "grow" },
          h("h2", null, `Grade ${r.grade}`),
          h(
            "p",
            { class: "muted" },
            r.issues.length
              ? `${r.issues.length} issue${r.issues.length === 1 ? "" : "s"} lowered the score.`
              : "Nothing is lowering the score.",
          ),
          h(
            "div",
            { class: "row wrap" },
            Object.entries(r.stats).map(([k, v]) =>
              badge(`${v} ${k.replace(/([A-Z])/g, " $1").toLowerCase()}`),
            ),
          ),
        ),
      ),
      r.issues.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "What is holding the score down")),
            table(
              [
                { label: "Severity", render: (i) => badge(i.severity, sevKind(i.severity)) },
                { label: "Source", key: "source" },
                { label: "Issue", key: "message" },
              ],
              r.issues,
              { dense: true },
            ),
          )
        : callout("good", "No issues found."),
      Object.keys(r.stpRoots || {}).length
        ? callout(
            "",
            h("b", null, "Spanning tree roots: "),
            Object.entries(r.stpRoots)
              .map(([v, d]) => `VLAN ${v}: ${d.join(", ")}`)
              .join("; "),
            Object.values(r.stpRoots).some((d) => d.length > 1)
              ? " (more than one root means separate switch groups)"
              : "",
          )
        : null,
      kind === "bad"
        ? callout(
            "warn",
            "A low score usually comes from addressing or adjacency problems. Check Addressing and Config review next.",
          )
        : null,
    );
  }

  function scoreRing(score, grade) {
    const r = 34;
    const c = 2 * Math.PI * r;
    const colour = score >= 85 ? "var(--up)" : score >= 60 ? "var(--warn)" : "var(--down)";
    const wrap = h("div", {
      style: { width: "88px", height: "88px", position: "relative", flex: "none" },
    });
    wrap.innerHTML = `<svg viewBox="0 0 88 88" width="88" height="88"><circle cx="44" cy="44" r="${r}" fill="none" stroke="var(--line)" stroke-width="9"/><circle cx="44" cy="44" r="${r}" fill="none" stroke="${colour}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(score / 100) * c} ${c}" transform="rotate(-90 44 44)"/></svg>`;
    wrap.append(
      h(
        "div",
        {
          style: {
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            lineHeight: 1.1,
          },
        },
        h(
          "div",
          null,
          h("b", { style: { fontSize: "22px" } }, String(Math.round(score))),
          h("div", { class: "small muted" }, grade),
        ),
      ),
    );
    return wrap;
  }

  // ---------------------------------------------------------------- addressing
  async function ipam() {
    const r = await get(`${base()}/analysis/ipam`);
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "cols c3" },
        h(
          "div",
          { class: "card stat" },
          h("b", null, r.subnets.length),
          h("span", null, "subnets in use"),
        ),
        h(
          "div",
          { class: "card stat" },
          h("b", null, r.totalAddressesUsed),
          h("span", null, "addresses assigned"),
        ),
        h(
          "div",
          { class: "card stat" },
          h("b", null, r.aggregatedPrefixes.length),
          h("span", null, "summary routes possible"),
        ),
      ),
      r.findings.length
        ? h(
            "section",
            { class: "card" },
            h("div", { class: "card-h" }, h("h3", null, "Findings")),
            h(
              "div",
              { class: "card-b" },
              table(
                [
                  { label: "Severity", render: (f) => badge(f.severity, sevKind(f.severity)) },
                  { label: "Check", render: (f) => h("code", null, f.code) },
                  { label: "Detail", key: "message" },
                ],
                r.findings,
                { dense: true },
              ),
            ),
          )
        : callout("good", "The address plan has no overlaps or oversized subnets."),
      h(
        "section",
        { class: "card flat" },
        h("div", { class: "card-h" }, h("h3", null, "Subnets")),
        table(
          [
            { label: "Prefix", render: (s) => h("code", null, s.prefix), key: "prefix" },
            { label: "Usable", key: "usable" },
            { label: "Used", key: "used" },
            {
              label: "Utilisation",
              render: (s) =>
                h(
                  "div",
                  { style: { minWidth: "110px" } },
                  h(
                    "div",
                    { class: `progress ${s.utilisationPct > 90 ? "" : "good"}` },
                    h("i", { style: { width: `${Math.min(100, s.utilisationPct)}%` } }),
                  ),
                  h("span", { class: "small muted" }, `${s.utilisationPct}%`),
                ),
              sort: (s) => s.utilisationPct,
            },
            {
              label: "Members",
              render: (s) =>
                h(
                  "div",
                  { class: "small mono" },
                  s.members.map((m) => h("div", null, m)),
                ),
            },
          ],
          r.subnets,
          { dense: true },
        ),
      ),
      r.aggregatedPrefixes.length
        ? callout(
            "",
            h("b", null, "These prefixes could be summarised: "),
            r.aggregatedPrefixes.join(", "),
          )
        : null,
    );
  }

  // ---------------------------------------------------------------- lint
  async function lint() {
    const r = await get(`${base()}/analysis/lint`);
    const filter = { sev: "all", dev: "all" };
    const out = h("div");
    const devices = [...new Set(r.findings.map((f) => f.device))];
    const draw = () =>
      mount(
        out,
        table(
          [
            {
              label: "Severity",
              render: (f) => badge(f.severity, sevKind(f.severity)),
              sort: (f) => ({ error: 0, warn: 1, info: 2 })[f.severity],
            },
            { label: "Device", key: "device" },
            { label: "Check", render: (f) => h("code", null, f.code) },
            { label: "Finding", key: "message" },
            { label: "Suggested fix", render: (f) => (f.fix ? h("code", null, f.fix) : "") },
          ],
          r.findings.filter(
            (f) =>
              (filter.sev === "all" || f.severity === filter.sev) &&
              (filter.dev === "all" || f.device === filter.dev),
          ),
          { dense: true, empty: empty("No findings match") },
        ),
      );
    const sev = field("Severity", {
      type: "select",
      options: [
        ["all", "All"],
        ["error", "Errors"],
        ["warn", "Warnings"],
        ["info", "Notes"],
      ],
    });
    sev.input.addEventListener("change", () => {
      filter.sev = sev.get();
      draw();
    });
    const dev = field("Device", { type: "select", options: [["all", "All"], ...devices] });
    dev.input.addEventListener("change", () => {
      filter.dev = dev.get();
      draw();
    });
    draw();
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row wrap" },
        badge(`${r.counts.error} errors`, r.counts.error ? "down" : ""),
        badge(`${r.counts.warn} warnings`, r.counts.warn ? "warn" : ""),
        badge(`${r.counts.info} notes`, "info"),
      ),
      h("div", { class: "row" }, h("div", null, sev.node), h("div", null, dev.node)),
      out,
    );
  }

  // ---------------------------------------------------------------- redundancy
  async function redundancy() {
    const r = await get(`${base()}/analysis/redundancy`);
    const spof = r.singlePointsOfFailure;
    ctx.canvas.setNodeNotes(Object.fromEntries(spof.map((s) => [s.device, "SPOF"])));
    ctx.canvas.setLinkNotes(
      Object.fromEntries(r.criticalLinks.map((l) => [l.link, { color: "var(--warn)", width: 4 }])),
    );
    return h(
      "div",
      { class: "stack" },
      callout(spof.length || r.criticalLinks.length ? "warn" : "good", r.summary),
      spof.length
        ? h(
            "section",
            { class: "card flat" },
            h(
              "div",
              { class: "card-h" },
              h("h3", null, "Devices whose failure splits the network"),
            ),
            table(
              [
                {
                  label: "Device",
                  render: (s) =>
                    h(
                      "a",
                      {
                        href: "#",
                        onclick: (e) => {
                          e.preventDefault();
                          ctx.select({ type: "device", id: s.device });
                        },
                      },
                      s.device,
                    ),
                },
                { label: "Type", key: "kind" },
                { label: "Network would split into", render: (s) => `${s.wouldSplitInto} parts` },
                { label: "Cut off from the rest", render: (s) => s.isolated.join(", ") },
              ],
              spof,
              { dense: true },
            ),
          )
        : null,
      r.criticalLinks.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "Cables with no alternative path")),
            table(
              [
                {
                  label: "Cable",
                  render: (l) =>
                    h(
                      "a",
                      {
                        href: "#",
                        onclick: (e) => {
                          e.preventDefault();
                          ctx.select({ type: "link", id: l.link });
                        },
                      },
                      l.link,
                    ),
                },
                { label: "Between", render: (l) => l.between.join(" – ") },
              ],
              r.criticalLinks,
              { dense: true },
            ),
          )
        : null,
      h(
        "p",
        { class: "hint" },
        `The network is ${r.components === 1 ? "one connected piece" : `${r.components} separate pieces`}. Affected devices and cables are marked on the canvas.`,
      ),
    );
  }

  // ---------------------------------------------------------------- reachability
  async function reach() {
    const r = await heavy(() => post(`${base()}/analysis/reachability`, {}));
    return h(
      "div",
      { class: "stack" },
      callout(
        r.percent === 100 ? "good" : r.percent >= 50 ? "warn" : "bad",
        h(
          "b",
          null,
          `${r.reachablePairs} of ${r.totalPairs} host pairs can talk (${r.percent}%). `,
        ),
        "Each cell is a simulated ping from the row host to the column host.",
      ),
      h(
        "div",
        { style: { overflow: "auto" } },
        h(
          "table",
          { class: "matrix" },
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              h("th", null, "from \\ to"),
              r.hosts.map((x) => h("th", null, x)),
            ),
          ),
          h(
            "tbody",
            null,
            r.hosts.map((from) =>
              h(
                "tr",
                null,
                h("th", null, from),
                r.hosts.map((to) => {
                  const v = r.cells[from][to];
                  return h(
                    "td",
                    {
                      class: v === "ok" ? "ok" : v === "self" ? "self" : "fail",
                      title: `${from} to ${to}: ${v}`,
                    },
                    v === "ok" ? "✓" : v === "self" ? "–" : "✕",
                  );
                }),
              ),
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "btn-row" },
        h("button", { class: "btn sm", type: "button", onclick: run }, "Run again"),
      ),
    );
  }

  // ---------------------------------------------------------------- failure what-if
  async function failure() {
    const t = ctx.topology();
    const target = field("Fail this", {
      type: "select",
      options: [
        ...t.links.map((l) => [`link:${l.id}`, `Cable ${l.id}: ${l.a.dev} – ${l.b.dev}`]),
        ...Object.values(t.devices)
          .filter((d) => !["pc", "server"].includes(d.kind))
          .map((d) => [`device:${d.id}`, `Device ${d.id}`]),
      ],
    });
    const out = h("div");
    const go = async () => {
      const [k, id] = target.get().split(":");
      mount(out, h("p", { class: "muted" }, "Failing it in a copy of the network…"));
      try {
        mount(
          out,
          failureResult(
            await heavy(() => post(`${base()}/analysis/failure-impact`, { [k]: id })),
            k,
            id,
          ),
        );
      } catch (e) {
        mount(out, callout("warn", describeError(e)));
      }
    };
    return h(
      "div",
      { class: "stack" },
      h(
        "p",
        { class: "muted" },
        "Pick a cable or device. NETLAB fails it on a copy, re-converges the routing protocols and reports which host pairs lose connectivity. Your project is not touched.",
      ),
      h(
        "div",
        { class: "row", style: { alignItems: "end" } },
        h("div", { class: "grow" }, target.node),
        h("button", { class: "btn primary", type: "button", onclick: go }, "Fail it"),
      ),
      out,
    );
  }

  function failureResult(r, kind, id) {
    if (kind === "link")
      ctx.canvas.setLinkNotes({ [id]: { color: "var(--down)", width: 5, text: "FAILED" } });
    else ctx.canvas.setNodeNotes({ [id]: "FAILED" });
    return h(
      "div",
      { class: "stack" },
      callout(
        r.lost.length ? "bad" : "good",
        h("b", null, r.verdict),
        `. Connected host pairs: ${r.pairsBefore} before, ${r.pairsAfter} after (of ${r.pairsTotal}).`,
      ),
      r.lost.length
        ? h(
            "div",
            null,
            h("h4", null, "Pairs that lose connectivity"),
            h(
              "div",
              { class: "row wrap", style: { marginTop: "6px" } },
              r.lost.map((p) => badge(p, "down")),
            ),
          )
        : null,
      r.gained?.length
        ? h(
            "div",
            null,
            h("h4", null, "Pairs that gain connectivity"),
            h(
              "div",
              { class: "row wrap" },
              r.gained.map((p) => badge(p, "up")),
            ),
          )
        : null,
      r.routeChanges.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "Routing table changes")),
            table(
              [
                { label: "Device", key: "device" },
                { label: "Prefix", render: (c) => h("code", null, c.prefix) },
                {
                  label: "Change",
                  render: (c) => badge(c.change, c.change === "lost" ? "down" : "info"),
                },
                {
                  label: "Was",
                  render: (c) =>
                    typeof c.was === "object" ? JSON.stringify(c.was) : (c.was ?? ""),
                },
              ],
              r.routeChanges,
              { dense: true },
            ),
          )
        : null,
      r.convergenceNotes?.length
        ? callout(
            "",
            h(
              "ul",
              { style: { margin: 0, paddingLeft: "18px" } },
              r.convergenceNotes.map((n) =>
                h("li", null, typeof n === "string" ? n : JSON.stringify(n)),
              ),
            ),
          )
        : null,
    );
  }

  // ---------------------------------------------------------------- capacity
  const flows = [];
  async function capacity() {
    const hosts = Object.values(ctx.topology().devices).filter(
      (d) => d.kind === "pc" || d.kind === "server",
    );
    if (hosts.length < 2)
      return empty(
        "Needs at least two hosts",
        "Add PCs or servers to describe traffic between them.",
      );
    if (!flows.length) flows.push({ from: hosts[0].id, to: hosts[hosts.length - 1].id, mbps: 50 });
    const list = h("div", { class: "stack", style: { gap: "8px" } });
    const out = h("div");
    const drawFlows = () =>
      mount(
        list,
        flows.map((f, i) => {
          const from = field("From", {
            type: "select",
            value: f.from,
            options: hosts.map((x) => x.id),
          });
          const to = field("To", { type: "select", value: f.to, options: hosts.map((x) => x.id) });
          const mbps = field("Demand (Mbps)", { type: "number", value: f.mbps, min: 0.1, step: 1 });
          from.input.addEventListener("change", () => {
            f.from = from.get();
          });
          to.input.addEventListener("change", () => {
            f.to = to.get();
          });
          mbps.input.addEventListener("input", () => {
            f.mbps = mbps.get();
          });
          return h(
            "div",
            { class: "row", style: { alignItems: "end" } },
            h("div", { class: "grow" }, from.node),
            h("div", { class: "grow" }, to.node),
            h("div", { class: "grow" }, mbps.node),
            h(
              "button",
              {
                class: "btn ghost sm",
                type: "button",
                onclick: () => {
                  flows.splice(i, 1);
                  drawFlows();
                },
              },
              "Remove",
            ),
          );
        }),
      );
    drawFlows();
    const go = async () => {
      mount(out, h("p", { class: "muted" }, "Pushing the flows through the network…"));
      try {
        mount(
          out,
          capacityResult(
            await heavy(() =>
              post(`${base()}/analysis/traffic`, {
                flows: flows.map((f) => ({ from: f.from, to: f.to, mbps: Number(f.mbps) })),
              }),
            ),
          ),
        );
      } catch (e) {
        mount(out, callout("warn", describeError(e)));
      }
    };
    return h(
      "div",
      { class: "stack" },
      h(
        "p",
        { class: "muted" },
        "Describe how much traffic each pair of hosts wants to send. NETLAB routes the flows over the real paths and shows which cables saturate.",
      ),
      list,
      h(
        "div",
        { class: "btn-row" },
        h(
          "button",
          {
            class: "btn sm",
            type: "button",
            onclick: () => {
              flows.push({ from: hosts[0].id, to: hosts[hosts.length - 1].id, mbps: 10 });
              drawFlows();
            },
          },
          "Add a flow",
        ),
        h("button", { class: "btn primary", type: "button", onclick: go }, "Simulate load"),
      ),
      out,
    );
  }

  function capacityResult(r) {
    const notes = {};
    for (const l of r.links) {
      const prior = notes[l.link];
      if (!prior || l.utilisationPct > prior.pct)
        notes[l.link] = {
          pct: l.utilisationPct,
          color:
            l.utilisationPct >= 90
              ? "var(--down)"
              : l.utilisationPct >= 60
                ? "var(--warn)"
                : "var(--up)",
          width: 5,
          text: `${Math.round(l.utilisationPct)}%`,
        };
    }
    ctx.canvas.setLinkNotes(notes);
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "cols c3" },
        h(
          "div",
          { class: "card stat" },
          h("b", null, fmt.mbps(r.totals.demandMbps)),
          h("span", null, "asked for"),
        ),
        h(
          "div",
          { class: "card stat" },
          h(
            "b",
            { class: r.totals.achievedMbps < r.totals.demandMbps ? "warnc" : "ok" },
            fmt.mbps(r.totals.achievedMbps),
          ),
          h("span", null, "delivered"),
        ),
        h(
          "div",
          { class: "card stat" },
          h("b", { class: r.totals.blockedFlows ? "bad" : "" }, r.totals.blockedFlows),
          h("span", null, "flows blocked"),
        ),
      ),
      r.advice.length
        ? callout(
            "warn",
            h("b", null, "Advice"),
            h(
              "ul",
              { style: { margin: "6px 0 0", paddingLeft: "18px" } },
              r.advice.map((a) => h("li", null, a)),
            ),
          )
        : null,
      h(
        "section",
        { class: "card flat" },
        h("div", { class: "card-h" }, h("h3", null, "Flows")),
        table(
          [
            { label: "Flow", key: "flow" },
            { label: "Asked", render: (f) => fmt.mbps(f.demandMbps) },
            { label: "Got", render: (f) => fmt.mbps(f.achievedMbps) },
            {
              label: "Loss",
              render: (f) => (f.lossPct ? h("span", { class: "bad" }, `${f.lossPct}%`) : "0%"),
            },
            {
              label: "Delay",
              render: (f) => (f.latencyMs === undefined ? "" : fmt.ms(f.latencyMs)),
            },
            {
              label: "Bottleneck",
              render: (f) => (f.blocked ? badge("blocked", "down") : f.bottleneck || ""),
            },
            { label: "Path", render: (f) => h("span", { class: "small mono" }, f.path.join(", ")) },
          ],
          r.flows,
          { dense: true },
        ),
      ),
      r.links.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "Cable load")),
            table(
              [
                { label: "Cable", key: "link" },
                { label: "Direction", key: "direction" },
                { label: "Capacity", render: (l) => fmt.mbps(l.capacityMbps) },
                { label: "Offered", render: (l) => fmt.mbps(l.offeredMbps) },
                { label: "Carried", render: (l) => fmt.mbps(l.carriedMbps) },
                {
                  label: "Load",
                  render: (l) =>
                    h(
                      "div",
                      { style: { minWidth: "110px" } },
                      h(
                        "div",
                        { class: `progress ${l.utilisationPct >= 90 ? "" : "good"}` },
                        h("i", {
                          style: {
                            width: `${Math.min(100, l.utilisationPct)}%`,
                            background:
                              l.utilisationPct >= 90
                                ? "var(--down)"
                                : l.utilisationPct >= 60
                                  ? "var(--warn)"
                                  : "",
                          },
                        }),
                      ),
                      h("span", { class: "small muted" }, `${Math.round(l.utilisationPct)}%`),
                    ),
                  sort: (l) => l.utilisationPct,
                },
                { label: "Queue", render: (l) => fmt.ms(l.queueDelayMs) },
              ],
              r.links,
              { dense: true },
            ),
          )
        : null,
      h(
        "p",
        { class: "hint" },
        "Cable load is drawn on the canvas: green under 60%, amber under 90%, red above.",
      ),
    );
  }

  // ---------------------------------------------------------------- compliance
  async function compliance() {
    const r = await heavy(() => post(`${base()}/analysis/compliance`, {}));
    const sevFilter = { sev: "all", dev: "all" };
    const findings = h("div");
    const devs = [...new Set(r.findings.map((f) => f.device))];
    const draw = () =>
      mount(
        findings,
        table(
          [
            {
              label: "Severity",
              render: (f) => badge(f.severity, sevKind(f.severity)),
              sort: (f) => ({ error: 0, warn: 1, info: 2 })[f.severity],
            },
            {
              label: "Rule",
              render: (f) =>
                h(
                  "div",
                  null,
                  h("code", null, f.rule),
                  h("div", { class: "small muted" }, f.title),
                ),
            },
            { label: "Device", key: "device" },
            { label: "Where", key: "where" },
            { label: "Detail", key: "detail" },
            { label: "", render: (f) => (f.fixable ? badge("auto-fix", "info") : "") },
          ],
          r.findings
            .filter(
              (f) =>
                (sevFilter.sev === "all" || f.severity === sevFilter.sev) &&
                (sevFilter.dev === "all" || f.device === sevFilter.dev),
            )
            .slice(0, 300),
          { dense: true, empty: empty("No findings match") },
        ),
      );
    const sv = field("Severity", {
      type: "select",
      options: [
        ["all", "All"],
        ["error", "Errors"],
        ["warn", "Warnings"],
        ["info", "Notes"],
      ],
    });
    sv.input.addEventListener("change", () => {
      sevFilter.sev = sv.get();
      draw();
    });
    const dv = field("Device", { type: "select", options: [["all", "All"], ...devs] });
    dv.input.addEventListener("change", () => {
      sevFilter.dev = dv.get();
      draw();
    });
    draw();
    const colour = r.score >= 85 ? "ok" : r.score >= 60 ? "warnc" : "bad";
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row", style: { gap: "18px" } },
        scoreRing(r.score, "score"),
        h(
          "div",
          { class: "grow" },
          h("h2", { class: colour }, `${r.score} out of 100 against the baseline`),
          h(
            "div",
            { class: "row wrap", style: { marginTop: "6px" } },
            Object.entries(r.bySeverity).map(([k, v]) => badge(`${v} ${k}`, sevKind(k))),
          ),
          h(
            "div",
            { class: "btn-row", style: { marginTop: "10px" } },
            h(
              "button",
              { class: "btn primary sm", type: "button", onclick: remediate },
              "Preview automatic fixes",
            ),
            h("button", { class: "btn sm", type: "button", onclick: run }, "Re-check"),
          ),
        ),
      ),
      h(
        "section",
        { class: "card flat" },
        h("div", { class: "card-h" }, h("h3", null, "Baseline rules")),
        table(
          [
            { label: "Rule", render: (x) => h("code", null, x.id) },
            { label: "Requirement", key: "title" },
            { label: "Severity", render: (x) => badge(x.severity, sevKind(x.severity)) },
            {
              label: "Failing",
              render: (x) =>
                x.failing ? h("b", { class: "bad" }, x.failing) : h("span", { class: "ok" }, "0"),
              sort: (x) => x.failing,
            },
            { label: "Auto-fix", render: (x) => (x.autoFix ? "yes" : "no") },
          ],
          r.rules,
          { dense: true },
        ),
      ),
      h(
        "section",
        { class: "card flat" },
        h("div", { class: "card-h" }, h("h3", null, "Device by rule")),
        h(
          "div",
          { style: { overflow: "auto", padding: "10px" } },
          h(
            "table",
            { class: "matrix" },
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                h("th", null, "Device"),
                r.rules.map((x) => h("th", { title: x.title }, x.id)),
              ),
            ),
            h(
              "tbody",
              null,
              r.matrix.map((row) =>
                h(
                  "tr",
                  null,
                  h("th", null, row.device),
                  r.rules.map((x) => {
                    const v = row.results[x.id];
                    return h(
                      "td",
                      {
                        class: v === "pass" ? "ok" : v === "fail" ? "fail" : "self",
                        title: `${x.title}: ${v}`,
                      },
                      v === "pass" ? "✓" : v === "fail" ? "✕" : "·",
                    );
                  }),
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-h" }, h("h3", null, `Findings (${r.findings.length})`)),
        h(
          "div",
          { class: "card-b stack" },
          h("div", { class: "row" }, h("div", null, sv.node), h("div", null, dv.node)),
          findings,
        ),
      ),
    );
  }

  async function remediate() {
    let plan;
    try {
      plan = await heavy(() => post(`${base()}/compliance/remediate`, { dryRun: true }));
    } catch (e) {
      toast(describeError(e), "err");
      return;
    }
    dialog({
      title: "Automatic compliance fixes",
      wide: true,
      content: h(
        "div",
        { class: "stack" },
        callout(
          "",
          h("b", null, `Current score ${plan.before}. `),
          plan.plan.length
            ? "These configuration lines would be added. Nothing has been changed yet."
            : "There is nothing NETLAB can fix automatically.",
        ),
        ...plan.plan.map((s) =>
          h(
            "div",
            null,
            h("h4", null, s.device),
            h(
              "pre",
              {
                class: "mono",
                style: { background: "var(--paper-2)", padding: "8px", borderRadius: "6px" },
              },
              s.config,
            ),
          ),
        ),
        plan.skipped.length
          ? h(
              "section",
              { class: "card flat" },
              h("div", { class: "card-h" }, h("h3", null, "Left for you")),
              table(
                [
                  { label: "Rule", key: "rule" },
                  { label: "Where", key: "where" },
                  { label: "Why", key: "why" },
                ],
                plan.skipped,
                { dense: true },
              ),
            )
          : null,
      ),
      buttons: [
        { label: "Close" },
        plan.plan.length
          ? {
              label: "Apply these fixes",
              kind: "primary",
              onClick: async () => {
                if (
                  !(await confirmDialog(
                    "Apply fixes",
                    `Add the configuration above to ${plan.plan.length} device${plan.plan.length === 1 ? "" : "s"}?`,
                    { confirmLabel: "Apply" },
                  ))
                )
                  return false;
                const res = await attempt(() =>
                  heavy(() => post(`${base()}/compliance/remediate`, { dryRun: false })),
                );
                if (!res) return false;
                toast(`Score went from ${res.scoreBefore} to ${res.scoreAfter}`, "good");
                await ctx.refresh({ quiet: true });
                run();
                return true;
              },
            }
          : null,
      ].filter(Boolean),
    });
  }

  drawNav();
  run();
  return {
    node: root,
    onShow: () => {},
    destroy: () => {
      ctx.canvas.setLinkNotes(null);
      ctx.canvas.setNodeNotes(null);
    },
  };
}

/** Used by the cable inspector: run a failure analysis for one cable or device and show it in a dialog. */
export async function showFailureImpact(ctx, target) {
  const body = h("p", { class: "muted" }, "Failing it in a copy of the network…");
  const dlg = dialog({
    title: `Failure impact: ${Object.values(target)[0]}`,
    wide: true,
    content: body,
    buttons: [{ label: "Close" }],
  });
  try {
    const r = await heavy(() =>
      post(`/projects/${ctx.projectId()}/analysis/failure-impact`, target),
    );
    mount(
      dlg.body,
      h(
        "div",
        { class: "stack" },
        callout(
          r.lost.length ? "bad" : "good",
          h("b", null, r.verdict),
          `. Connected host pairs: ${r.pairsBefore} before, ${r.pairsAfter} after.`,
        ),
        r.lost.length
          ? h(
              "div",
              { class: "row wrap" },
              r.lost.map((p) => badge(p, "down")),
            )
          : null,
        r.routeChanges.length
          ? table(
              [
                { label: "Device", key: "device" },
                { label: "Prefix", render: (c) => h("code", null, c.prefix) },
                { label: "Change", key: "change" },
              ],
              r.routeChanges,
              { dense: true },
            )
          : h("p", { class: "muted" }, "No routing table changes."),
      ),
    );
  } catch (e) {
    mount(dlg.body, callout("warn", describeError(e)));
  }
}
