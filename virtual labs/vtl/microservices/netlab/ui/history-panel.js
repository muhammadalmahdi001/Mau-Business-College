// Result history for the Send traffic panel: every operation run in this session is kept, so an earlier ping or
// traceroute can be reopened and compared without sending it again.
import { h, mount, badge, table, fmt, callout, empty, kv, card } from "./kit.js";

const store = new Map(); // project id -> entries, newest first
const LIMIT = 30;

export function remember(projectId, kind, body, response) {
  const list = store.get(projectId) || [];
  list.unshift({ id: `${Date.now()}-${list.length}`, at: Date.now(), kind, body, response });
  store.set(projectId, list.slice(0, LIMIT));
}

export const entriesFor = (projectId) => store.get(projectId) || [];

const TITLES = {
  ping: "Ping",
  traceroute: "Traceroute",
  tcp: "TCP connect",
  dns: "DNS lookup",
  dhcp: "DHCP request",
  "arp-announce": "ARP spoof",
  "mac-flood": "MAC flood",
};

/** One-line outcome for the list. */
export function outcome(entry) {
  const r = entry.response.result;
  switch (entry.kind) {
    case "ping":
      return {
        ok: r.stats.received > 0,
        text: r.stats.received
          ? `${r.stats.received} of ${r.stats.sent} replies, ${r.stats.lossPct}% loss`
          : "no replies",
      };
    case "traceroute":
      return {
        ok: r.reached,
        text: r.reached
          ? `reached in ${r.hops.length} hops`
          : `stopped after ${r.hops.length} hops`,
      };
    case "tcp":
      return { ok: r.state === "established", text: r.state };
    case "dns":
      return {
        ok: !!r.addresses?.length,
        text: r.addresses?.length ? r.addresses.join(", ") : r.status,
      };
    case "dhcp":
      return { ok: !!r.lease, text: r.lease ? "lease obtained" : r.status };
    default:
      return { ok: false, text: r.outcome || "done" };
  }
}

const target = (entry) =>
  entry.body.to || entry.body.name || entry.body.claim || entry.body.host || "";
const origin = (entry) => entry.body.from || entry.body.host || "";

export function historyView(projectId, { onOpen, onClear }) {
  const entries = entriesFor(projectId);
  if (!entries.length)
    return empty("Nothing sent yet", "Operations you run appear here so you can reopen them.");
  const compare = new Set();
  const out = h("div");
  const draw = () => {
    const picked = entries.filter((e) => compare.has(e.id));
    mount(
      out,
      h(
        "div",
        { class: "stack" },
        table(
          [
            {
              label: "",
              sortable: false,
              render: (e) =>
                h("input", {
                  type: "checkbox",
                  checked: compare.has(e.id),
                  onchange: (ev) => {
                    if (ev.target.checked) {
                      if (compare.size >= 2) {
                        ev.target.checked = false;
                        return;
                      }
                      compare.add(e.id);
                    } else compare.delete(e.id);
                    draw();
                  },
                }),
            },
            { label: "When", render: (e) => new Date(e.at).toLocaleTimeString(), key: "at" },
            {
              label: "What",
              render: (e) => h("b", null, TITLES[e.kind] || e.kind),
              sort: (e) => e.kind,
            },
            { label: "From", render: (e) => origin(e) },
            { label: "To", render: (e) => h("span", { class: "mono" }, target(e)) },
            {
              label: "Outcome",
              render: (e) => {
                const o = outcome(e);
                return badge(o.text, o.ok ? "up" : "down");
              },
              sortable: false,
            },
            {
              label: "Frames",
              render: (e) => e.response.summary?.framesSent ?? "",
              sort: (e) => e.response.summary?.framesSent ?? 0,
            },
            {
              label: "",
              class: "right",
              sortable: false,
              render: (e) =>
                h(
                  "button",
                  { class: "btn sm", type: "button", onclick: () => onOpen(e) },
                  "Reopen",
                ),
            },
          ],
          entries,
          { dense: true },
        ),
        picked.length === 2
          ? compareView(picked)
          : h("p", { class: "hint" }, "Tick two entries to compare them side by side."),
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              onclick: () => {
                store.set(projectId, []);
                onClear();
              },
            },
            "Clear the history",
          ),
        ),
      ),
    );
  };
  draw();
  return out;
}

function compareView([a, b]) {
  const rows = [
    ["Operation", (e) => TITLES[e.kind] || e.kind],
    ["From", origin],
    ["To", target],
    ["Outcome", (e) => outcome(e).text],
    ["Frames sent", (e) => e.response.summary?.framesSent],
    ["Frames dropped", (e) => e.response.summary?.framesDropped],
    ["Events in the trace", (e) => e.response.summary?.events],
    [
      "Simulated time",
      (e) =>
        e.response.summary?.simulatedMs === undefined ? "" : fmt.ms(e.response.summary.simulatedMs),
    ],
    [
      "Average round trip",
      (e) => (e.response.result.stats ? fmt.ms(e.response.result.stats.avgMs) : ""),
    ],
  ];
  const differs = (fn) => String(fn(a) ?? "") !== String(fn(b) ?? "");
  return card(
    "Side by side",
    table(
      [
        { label: "", render: ([k]) => h("b", null, k) },
        {
          label: `${new Date(a.at).toLocaleTimeString()}`,
          render: ([, fn]) => String(fn(a) ?? ""),
        },
        {
          label: `${new Date(b.at).toLocaleTimeString()}`,
          render: ([, fn]) => String(fn(b) ?? ""),
        },
        { label: "", render: ([, fn]) => (differs(fn) ? badge("differs", "warn") : "") },
      ],
      rows,
      { dense: true },
    ),
    { flat: true },
  );
}
