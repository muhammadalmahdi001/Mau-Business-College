// Learner screens: timed exams, subnetting practice, and the address and ACL calculators.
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
  card,
  stat,
  pageHead,
  empty,
  attempt,
  describeError,
  confirmDialog,
  navigate,
  segmented,
  barList,
  kv,
  toast,
  ApiError,
} from "./kit.js";
import { catalogue } from "./pages-home.js";

// ---------------------------------------------------------------- exams
const STATUS_LABEL = {
  "not-started": "Not started",
  "in-progress": "In progress",
  submitted: "Submitted",
  expired: "Time ran out",
};
const STATUS_KIND = {
  "not-started": "info",
  "in-progress": "warn",
  submitted: "up",
  expired: "down",
};

export async function examsPage() {
  const { exams } = await get("/exams");
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Exams",
      "Timed assessments. Each lab is a fresh broken network, hints are off, and everything is marked automatically when you submit or time runs out.",
    ),
    exams.length
      ? card(
          null,
          table(
            [
              {
                label: "Exam",
                render: (e) =>
                  h("div", null, h("b", null, e.title), h("div", { class: "muted small" }, e.id)),
              },
              { label: "Time allowed", render: (e) => `${e.minutes} minutes` },
              { label: "Labs", key: "scenarios" },
              { label: "Pass mark", render: (e) => `${e.passMarkPct}%` },
              {
                label: "Status",
                render: (e) =>
                  e.status ? badge(STATUS_LABEL[e.status] || e.status, STATUS_KIND[e.status]) : "",
              },
              {
                label: "",
                class: "right",
                render: (e) =>
                  h(
                    "a",
                    {
                      class: `btn sm ${e.status === "not-started" ? "primary" : ""}`,
                      href: `#/exams/${e.id}`,
                    },
                    e.status === "not-started"
                      ? "Read and begin"
                      : e.status === "in-progress"
                        ? "Continue"
                        : "View result",
                  ),
              },
            ],
            exams,
          ),
          { flat: true },
        )
      : empty("No exams are assigned to you", "When a trainer sets one, it appears here."),
  );
}

export async function examAttemptPage({ id }) {
  const exam = await get(`/exams/${id}`);
  const cat = await catalogue();
  const page = h("div", { class: "page stack" });
  let timer = null;
  let attemptDoc = null;

  const titleOf = (sid) => cat.scenarios.find((s) => s.id === sid)?.title || sid;

  async function load() {
    try {
      attemptDoc = await get(`/exams/${id}/attempt`);
    } catch (e) {
      if (e instanceof ApiError && /not started/i.test(e.message)) {
        attemptDoc = null;
      } else throw e;
    }
    draw();
  }

  function draw() {
    clearInterval(timer);
    if (!attemptDoc) {
      mount(page, intro());
      return;
    }
    mount(page, attemptView());
  }

  function intro() {
    return h(
      "div",
      { class: "stack" },
      pageHead(exam.title, `${exam.minutes} minutes, pass mark ${exam.passMarkPct}%`, [
        h("a", { class: "btn", href: "#/exams" }, "Back to exams"),
      ]),
      card(
        "Before you begin",
        h(
          "div",
          { class: "stack" },
          exam.instructions ? h("p", null, exam.instructions) : null,
          callout(
            "warn",
            h("b", null, "You get one attempt. "),
            "The timer starts when you press Begin and keeps running if you close the page. Hints are off. When time ends, every lab is marked and locked.",
          ),
          h(
            "div",
            null,
            h("h4", null, `${exam.scenarios.length} lab${exam.scenarios.length === 1 ? "" : "s"}`),
            h(
              "ol",
              { style: { margin: "4px 0 0", paddingLeft: "20px" } },
              exam.scenarios.map((s) => h("li", null, s)),
            ),
          ),
          h(
            "div",
            { class: "btn-row" },
            h("button", { class: "btn primary", type: "button", onclick: begin }, "Begin the exam"),
          ),
        ),
      ),
    );
  }

  async function begin() {
    if (
      !(await confirmDialog(
        "Begin the exam",
        `The ${exam.minutes} minute timer starts now and cannot be paused.`,
        { confirmLabel: "Start the clock" },
      ))
    )
      return;
    const res = await attempt(() => post(`/exams/${id}/start`, {}));
    if (res) {
      attemptDoc = res;
      draw();
    }
  }

  function attemptView() {
    const a = attemptDoc;
    const finished = !!a.submittedAt;
    const clock = h("span", { class: "mono", style: { fontSize: "26px", fontWeight: 600 } });
    const tick = () => {
      const left = Math.max(0, Math.round((a.deadline - Date.now()) / 1000));
      clock.textContent = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
      clock.style.color = left < 300 ? "var(--down)" : "var(--ink)";
      if (left === 0 && !finished) {
        clearInterval(timer);
        load();
      }
    };
    if (!finished) {
      tick();
      timer = setInterval(tick, 1000);
    }
    const result = a.result;
    return h(
      "div",
      { class: "stack" },
      pageHead(
        a.exam.title,
        finished
          ? "This attempt is finished and locked."
          : "Open each lab, fix the network, then submit.",
        [
          h("a", { class: "btn", href: "#/exams" }, "Back to exams"),
          !finished
            ? h("button", { class: "btn primary", type: "button", onclick: submit }, "Submit exam")
            : null,
        ],
      ),
      !finished
        ? h(
            "div",
            { class: "card" },
            h(
              "div",
              { class: "card-b row" },
              h("div", null, h("div", { class: "muted small" }, "Time left"), clock),
              h("div", { class: "grow" }),
              h("div", { class: "muted small" }, `Pass mark ${a.exam.passMarkPct}%`),
            ),
          )
        : null,
      result
        ? callout(
            result.passed ? "good" : "bad",
            h("b", null, result.passed ? "Passed. " : "Not passed. "),
            `${result.score} of ${result.max} points, ${result.percent}%.`,
          )
        : null,
      card(
        "Labs",
        table(
          [
            { label: "Lab", render: (r) => titleOf(r.sid) },
            {
              label: "Result",
              render: (r) => {
                const s = result?.scenarios.find((x) => x.scenario === r.sid);
                return s
                  ? badge(
                      `${s.score} of ${s.max}${s.solved ? ", solved" : ""}`,
                      s.solved ? "up" : "warn",
                    )
                  : badge(finished ? "locked" : "open", finished ? "" : "info");
              },
            },
            {
              label: "",
              class: "right",
              render: (r) =>
                h(
                  "a",
                  { class: "btn sm primary", href: `#/project/${r.pid}` },
                  finished ? "View" : "Open workspace",
                ),
            },
          ],
          Object.entries(a.projects).map(([sid, pid]) => ({ sid, pid })),
          { dense: false },
        ),
        { flat: true },
      ),
    );
  }

  async function submit() {
    if (
      !(await confirmDialog(
        "Submit the exam",
        "Every lab is marked now and then locked. You cannot continue afterwards.",
        { confirmLabel: "Submit and mark", danger: true },
      ))
    )
      return;
    try {
      attemptDoc = await post(`/exams/${id}/submit`, {});
      draw();
    } catch (e) {
      toast(
        e.status === 429
          ? "Marking is rate limited. Wait a few seconds and submit again."
          : describeError(e),
        "err",
      );
    }
  }

  await load();
  return { node: page, cleanup: () => clearInterval(timer) };
}

// ---------------------------------------------------------------- subnetting practice
const PRACTICE_TYPES = [
  ["mixed", "Mixed"],
  ["subnet", "Find the subnet"],
  ["mask", "Masks"],
  ["which-subnet", "Which subnet"],
  ["summarise", "Summarise routes"],
  ["host-prefix", "Hosts to prefix"],
  ["binary", "Binary"],
];

export async function practicePage() {
  const stats = await get("/practice/stats");
  const page = h("div", { class: "page stack" });
  const body = h("div", { class: "stack" });
  const setup = { type: "mixed", level: "medium", count: 5 };
  let set = null;

  const draw = () => {
    const type = field("Question type", {
      type: "select",
      value: setup.type,
      options: PRACTICE_TYPES,
    });
    const level = field("Difficulty", {
      type: "select",
      value: setup.level,
      options: [
        ["easy", "Easy"],
        ["medium", "Medium"],
        ["hard", "Hard"],
      ],
    });
    const count = field("Questions", { type: "number", value: setup.count, min: 1, max: 20 });
    type.input.addEventListener("change", () => {
      setup.type = type.get();
    });
    level.input.addEventListener("change", () => {
      setup.level = level.get();
    });
    count.input.addEventListener("input", () => {
      setup.count = Math.max(1, Math.min(20, count.get() || 5));
    });
    mount(
      body,
      card(
        "New practice set",
        h(
          "div",
          { class: "form-grid", style: { alignItems: "end" } },
          type.node,
          level.node,
          count.node,
          h(
            "button",
            { class: "btn primary", type: "button", onclick: newSet },
            "Generate questions",
          ),
        ),
      ),
      set ? questions() : null,
    );
  };

  async function newSet() {
    const res = await attempt(() => post("/practice/new", { ...setup }));
    if (res) {
      set = { ...res, answers: {}, result: null };
      draw();
    }
  }

  function questions() {
    const inputs = {};
    const out = h("div", { class: "stack" });
    for (const q of set.questions) {
      inputs[q.id] = {};
      const res = set.result?.results.find((r) => r.id === q.id);
      out.append(
        h(
          "section",
          { class: "card" },
          h(
            "div",
            { class: "card-h" },
            h("h3", null, `${q.id.replace("q", "Question ")}. ${q.prompt}`),
            badge(q.type),
            res
              ? badge(
                  res.allCorrect ? "correct" : "check the answers",
                  res.allCorrect ? "up" : "warn",
                )
              : null,
          ),
          h(
            "div",
            { class: "card-b stack" },
            h(
              "div",
              { class: "form-grid" },
              q.fields.map((f) => {
                const fld = field(label(f), { value: set.answers[q.id]?.[f] ?? "" });
                inputs[q.id][f] = fld;
                fld.input.disabled = !!set.result;
                if (res) fld.input.style.borderColor = res.correct[f] ? "var(--up)" : "var(--down)";
                return fld.node;
              }),
            ),
            res && !res.allCorrect
              ? h(
                  "div",
                  { class: "stack", style: { gap: "6px" } },
                  kv(
                    Object.entries(res.expected).map(([k, v]) => [
                      label(k),
                      h("code", null, String(v)),
                    ]),
                  ),
                  callout("", res.explanation),
                )
              : null,
          ),
        ),
      );
    }
    const collect = () => {
      for (const q of set.questions)
        set.answers[q.id] = Object.fromEntries(
          Object.entries(inputs[q.id]).map(([k, f]) => [k, f.get()]),
        );
    };
    if (!set.result) {
      out.append(
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn primary",
              type: "button",
              onclick: async () => {
                collect();
                const res = await attempt(() =>
                  post("/practice/check", {
                    type: set.type,
                    count: set.count,
                    level: set.level,
                    seed: set.seed,
                    answers: set.answers,
                  }),
                );
                if (res) {
                  set.result = res;
                  draw();
                }
              },
            },
            "Check my answers",
          ),
        ),
      );
    } else {
      out.append(
        callout(
          set.result.percent >= 80 ? "good" : "warn",
          h(
            "b",
            null,
            `${set.result.score} of ${set.result.max} fields right (${set.result.percent}%). `,
          ),
          "Every set is stored in your practice record.",
        ),
        h(
          "div",
          { class: "btn-row" },
          h("button", { class: "btn primary", type: "button", onclick: newSet }, "Another set"),
        ),
      );
    }
    return out;
  }

  const label = (f) =>
    ({
      network: "Network address",
      broadcast: "Broadcast address",
      firstHost: "First usable host",
      lastHost: "Last usable host",
      usableHosts: "Usable hosts",
      mask: "Subnet mask",
      prefix: "Prefix length",
      wildcard: "Wildcard mask",
    })[f] ||
    f
      .replace(/([A-Z])/g, " $1")
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());

  const record = card(
    "Your practice record",
    stats.sessions
      ? h(
          "div",
          { class: "stack" },
          h(
            "div",
            { class: "cols c3" },
            stat(stats.sessions, "sets completed"),
            stat(
              `${Math.round((stats.score / Math.max(1, stats.max)) * 100)}%`,
              "fields correct overall",
            ),
            stat(
              stats.recent.length
                ? `${Math.round(stats.recent.slice(-5).reduce((s, r) => s + r.percent, 0) / Math.min(5, stats.recent.length))}%`
                : "–",
              "last five sets",
            ),
          ),
          Object.keys(stats.byType).length
            ? h(
                "div",
                null,
                h("h4", null, "By question type"),
                barList(
                  Object.entries(stats.byType).map(([k, v]) => ({
                    label: `${k} (${v.right} of ${v.total})`,
                    value: Math.round((v.right / v.total) * 100),
                    kind: v.right / v.total < 0.5 ? "bad" : v.right / v.total < 0.8 ? "warn" : "",
                  })),
                  { max: 100, unit: "%" },
                ),
              )
            : null,
        )
      : h("p", { class: "muted" }, "Nothing recorded yet. Finish a set and it appears here."),
  );

  draw();
  page.append(
    pageHead(
      "Subnetting practice",
      "Questions are generated fresh each time and marked field by field, with a worked explanation for anything you miss.",
    ),
    h("div", { class: "split", style: { gridTemplateColumns: "1fr 340px" } }, body, record),
  );
  return page;
}

// ---------------------------------------------------------------- calculators
const TOOLS = [
  ["subnet", "Subnet calculator"],
  ["vlsm", "VLSM planner"],
  ["aggregate", "Route summarisation"],
  ["acl", "ACL tester"],
  ["frame", "Frame decoder"],
];

export async function toolsPage() {
  const page = h("div", { class: "page stack" });
  const body = h("div", { class: "stack" });
  let tool = "subnet";
  const draw = () => mount(body, { subnet, vlsm, aggregate, acl, frame }[tool]());
  page.append(
    pageHead(
      "Calculators",
      "These run on the lab service with the same address maths the simulator uses.",
    ),
    segmented(TOOLS, tool, (k) => {
      tool = k;
      draw();
    }),
    body,
  );
  draw();
  return page;
}

function runner(button, fn, out) {
  button.addEventListener("click", async () => {
    mount(out, h("p", { class: "muted" }, "Working…"));
    try {
      mount(out, await fn());
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  });
}

function subnet() {
  const cidr = field("Address and prefix", {
    value: "10.1.2.3/26",
    placeholder: "192.168.1.77/27",
  });
  const out = h("div");
  const go = h("button", { class: "btn primary", type: "button" }, "Calculate");
  cidr.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") go.click();
  });
  runner(
    go,
    async () => {
      const r = await post("/tools/subnet", { cidr: cidr.get().trim() });
      return h(
        "div",
        { class: "stack" },
        kv([
          ["Network", r.network],
          ["Prefix", r.prefix],
          ["Subnet mask", r.mask],
          ["Wildcard mask", r.wildcard],
          ["Broadcast", r.broadcast],
          ["First usable host", r.firstHost],
          ["Last usable host", r.lastHost],
          ["Usable hosts", fmt.num(r.usableHosts)],
          ["Address class", r.class],
        ]),
        h("div", null, h("h4", null, "Mask in binary"), h("code", null, r.binaryMask)),
      );
    },
    out,
  );
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "row", style: { alignItems: "end" } },
      h("div", { class: "grow" }, cidr.node),
      go,
    ),
    out,
  );
}

function vlsm() {
  const base = field("Address block to divide", { value: "192.168.0.0/24" });
  const rows = [
    { name: "Sales", hosts: 100 },
    { name: "Engineering", hosts: 50 },
    { name: "Links", hosts: 2 },
  ];
  const list = h("div", { class: "stack", style: { gap: "8px" } });
  const out = h("div");
  const drawRows = () =>
    mount(
      list,
      rows.map((r, i) => {
        const name = field("Subnet name", { value: r.name });
        const hosts = field("Hosts needed", { type: "number", value: r.hosts, min: 1 });
        name.input.addEventListener("input", () => {
          r.name = name.get();
        });
        hosts.input.addEventListener("input", () => {
          r.hosts = hosts.get();
        });
        return h(
          "div",
          { class: "row", style: { alignItems: "end" } },
          h("div", { class: "grow" }, name.node),
          h("div", { class: "grow" }, hosts.node),
          h(
            "button",
            {
              class: "btn ghost sm",
              type: "button",
              onclick: () => {
                rows.splice(i, 1);
                drawRows();
              },
            },
            "Remove",
          ),
        );
      }),
    );
  drawRows();
  const go = h("button", { class: "btn primary", type: "button" }, "Plan the subnets");
  runner(
    go,
    async () => {
      const r = await post("/vlsm", {
        base: base.get().trim(),
        requirements: rows.map((x) => ({ name: x.name, hosts: Number(x.hosts) })),
      });
      return h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "cols c3" },
          stat(r.addressesAllocated, "addresses allocated"),
          stat(r.addressesFree, "addresses left"),
          stat(`${r.efficiencyPct}%`, "efficiency"),
        ),
        table(
          [
            { label: "Name", key: "name" },
            { label: "Needed", key: "hostsNeeded" },
            { label: "Subnet", render: (a) => h("code", null, a.prefix) },
            { label: "Mask", key: "mask" },
            { label: "Usable", key: "usableHosts" },
            { label: "Gateway", key: "gateway" },
            { label: "Range", render: (a) => h("span", { class: "mono small" }, a.range) },
            { label: "Broadcast", key: "broadcast" },
            { label: "Spare", key: "spare" },
          ],
          r.allocations,
          { dense: true },
        ),
      );
    },
    out,
  );
  return h(
    "div",
    { class: "stack" },
    base.node,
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
            rows.push({ name: `Subnet ${rows.length + 1}`, hosts: 10 });
            drawRows();
          },
        },
        "Add a subnet",
      ),
      go,
    ),
    out,
  );
}

function aggregate() {
  const text = field("Prefixes, one per line", {
    type: "textarea",
    rows: 6,
    value: "10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/24",
  });
  const out = h("div");
  const go = h("button", { class: "btn primary", type: "button" }, "Summarise");
  runner(
    go,
    async () => {
      const r = await post("/tools/aggregate", {
        prefixes: text.get().split(/\s+/).filter(Boolean),
      });
      return h(
        "div",
        { class: "stack" },
        callout("", h("b", null, "Exact summary: "), r.aggregated.join(", ")),
        r.singleSupernet
          ? callout(
              r.singleSupernet.wastedAddresses ? "warn" : "good",
              h("b", null, `A single route would be ${r.singleSupernet.text}. `),
              r.singleSupernet.wastedAddresses
                ? `It would also cover ${fmt.num(r.singleSupernet.wastedAddresses)} addresses you do not use.`
                : "It covers nothing extra.",
            )
          : null,
      );
    },
    out,
  );
  return h("div", { class: "stack" }, text.node, h("div", { class: "btn-row" }, go), out);
}

function acl() {
  const rules = field("Access list rules, one per line", {
    type: "textarea",
    rows: 7,
    value: "permit tcp any any eq www\ndeny ip any any",
  });
  const pk = field("Test packets, one per line: source destination protocol port", {
    type: "textarea",
    rows: 5,
    value: "1.1.1.1 2.2.2.2 tcp 80\n1.1.1.1 2.2.2.2 tcp 22",
  });
  const out = h("div");
  const go = h("button", { class: "btn primary", type: "button" }, "Test");
  runner(
    go,
    async () => {
      const packets = pk
        .get()
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const [src, dst, proto, dport] = l.split(/\s+/);
          return { src, dst, proto, ...(dport ? { dport: Number(dport) } : {}) };
        });
      const r = await post("/tools/acl-test", { rules: rules.get(), packets });
      return h(
        "div",
        { class: "stack" },
        table(
          [
            {
              label: "Packet",
              render: (x) =>
                h(
                  "code",
                  null,
                  `${x.packet.src} → ${x.packet.dst} ${x.packet.proto}${x.packet.dport ? `/${x.packet.dport}` : ""}`,
                ),
            },
            {
              label: "Result",
              render: (x) => badge(x.action, x.action === "permit" ? "up" : "down"),
            },
            {
              label: "Matched",
              render: (x) =>
                x.implicit
                  ? h("span", { class: "muted" }, "implicit deny at the end")
                  : h("code", null, x.matched),
            },
          ],
          r.results,
          { dense: true },
        ),
        r.analysis.findings.length
          ? callout(
              "warn",
              h("b", null, "Problems with the list itself"),
              h(
                "ul",
                { style: { margin: "6px 0 0", paddingLeft: "18px" } },
                r.analysis.findings.map((f) =>
                  h("li", null, `${f.type}: ${f.rule}${f.effect ? ` (${f.effect})` : ""}`),
                ),
              ),
            )
          : callout("good", "No shadowed or redundant rules found."),
        r.analysis.detail?.length
          ? table(
              [
                { label: "Rule", render: (d) => h("code", null, d.rule) },
                { label: "Action", key: "action" },
                { label: "Effective share", render: (d) => `${d.effectiveSharePct}%` },
                {
                  label: "Status",
                  render: (d) => badge(d.status, d.status === "ok" ? "up" : "warn"),
                },
              ],
              r.analysis.detail,
              { dense: true },
            )
          : null,
      );
    },
    out,
  );
  return h(
    "div",
    { class: "stack" },
    h("div", { class: "cols c2" }, rules.node, pk.node),
    h("div", { class: "btn-row" }, go),
    out,
  );
}

function frame() {
  const hex = field("Frame bytes in hexadecimal", {
    type: "textarea",
    rows: 4,
    value: "ffffffffffff024df6aed87608060001080006040001024df6aed876c0a80a0b000000000000c0a80a01",
    hint: "Paste a hex dump from a capture",
  });
  const out = h("div");
  const go = h("button", { class: "btn primary", type: "button" }, "Decode");
  runner(
    go,
    async () => {
      const r = await post("/tools/frame-decode", { hex: hex.get() });
      const walk = (obj, depth = 0) =>
        Object.entries(obj).map(([k, v]) =>
          v && typeof v === "object"
            ? h(
                "div",
                { style: { marginLeft: `${depth * 14}px` } },
                h("b", null, k),
                walk(v, depth + 1),
              )
            : h(
                "div",
                { style: { marginLeft: `${depth * 14}px` }, class: "small" },
                h("span", { class: "muted" }, `${k}: `),
                h("code", null, String(v)),
              ),
        );
      return h(
        "div",
        { class: "stack" },
        callout("", h("b", null, `${r.protocol}: `), r.summary),
        kv([
          ["Source MAC", r.ciscoSrc],
          ["Destination MAC", r.ciscoDst],
          ["Ethertype", `0x${r.frame.etherType.toString(16)}`],
          ["VLAN", r.frame.vlan ?? "untagged"],
        ]),
        h(
          "section",
          { class: "card" },
          h("div", { class: "card-h" }, h("h3", null, "Decoded layers")),
          h("div", { class: "card-b" }, walk(r.frame.payload)),
        ),
      );
    },
    out,
  );
  return h("div", { class: "stack" }, hex.node, h("div", { class: "btn-row" }, go), out);
}
