// Lab terminal: run any feature from a command line. Handy for repeating a run with small changes,
// and close to how network and systems staff actually work.
import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { load, save } from "../lib/storage.mjs";
import { renderResult } from "../lib/result.mjs";
import {
  bindFields,
  commonPrefix,
  complete,
  COMMANDS,
  FEATURE_ID,
  parseCommand,
} from "../lib/terminal-parse.mjs";
import { defaultsOf } from "../lib/form.mjs";
import { duration, labName, relTime } from "../lib/format.mjs";
import { navigate } from "../lib/router.mjs";
import {
  start as timerStart,
  pause as timerPause,
  stop as timerStop,
  elapsedSeconds,
} from "../lib/timer.mjs";
import { clock } from "../lib/format.mjs";
import { pageHead } from "../components/ui.mjs";

export const title = "Lab terminal";

const HELP = [
  ["help", "Show this list"],
  ["ls [LAB|text]", "List features, e.g. ls IPLAB or ls subnet"],
  ["info ID", "Show a feature and its inputs"],
  ["run ID [name=value …] [--json]", 'Run a feature. Quote values with spaces: area="a b c"'],
  ["set name=value …", 'Change inputs used by the next "again"'],
  ["again", "Run the last feature again with its (possibly changed) inputs"],
  ["last", "Show the last result again"],
  ["fav ID / unfav ID", "Add or remove a favourite"],
  ["note ID text…", "Save a journal note against a feature"],
  ["hist [n]", "Show your last n runs (default 10)"],
  ["open ID", "Open a feature in the workbench"],
  ["stats", "A one-line progress summary"],
  ["timer start|pause|stop|show", "Control the study timer"],
  ["goto PAGE", "Go to labs, tracks, tasks, review, journal, history, portfolio, quizzes…"],
  ["clear", "Clear the screen"],
];
const PAGES = [
  "labs",
  "tracks",
  "tasks",
  "review",
  "journal",
  "history",
  "portfolio",
  "planner",
  "quizzes",
  "glossary",
  "skills",
  "insights",
  "achievements",
  "inbox",
  "settings",
  "help",
];

let cleanup = [];
export function dispose() {
  for (const f of cleanup) f();
  cleanup = [];
}

export async function render() {
  const cat = (await api.catalogue({ limit: 500 })).items;
  const ids = cat.map((f) => f.id);
  const byId = new Map(cat.map((f) => [f.id, f]));
  const details = new Map();
  const fdetail = async (id) => {
    if (!details.has(id)) details.set(id, await api.feature(id));
    return details.get(id);
  };
  let cmdHistory = load("terminal.history", []);
  let hi = cmdHistory.length;
  let last = null; // { id, input, result, ms }

  const screen = h("div", {
    class: "term-screen",
    role: "log",
    "aria-live": "polite",
    "aria-label": "Terminal output",
    tabindex: 0,
  });
  const input = h("input", {
    class: "term-input",
    type: "text",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "false",
    "aria-label": "Command",
    placeholder: "type help",
  });
  const wrap = h(
    "div",
    { class: "page wide" },
    pageHead({
      title: "Lab terminal",
      sub: "Run features from the keyboard. Tab completes commands and feature codes; ↑ ↓ recall earlier commands.",
    }),
    h(
      "div",
      { class: "term", onClick: () => input.focus() },
      screen,
      h("div", { class: "term-line" }, h("span", { class: "term-prompt" }, "vtl›"), input),
    ),
  );

  const print = (...nodes) => {
    screen.append(h("div", { class: "term-out" }, ...nodes));
    screen.scrollTop = screen.scrollHeight;
  };
  const say = (t, cls = "") => print(h("div", { class: cls }, t));
  const err = (t) => say(t, "term-err");
  const echo = (line) =>
    screen.append(
      h("div", { class: "term-echo" }, h("span", { class: "term-prompt" }, "vtl›"), ` ${line}`),
    );

  const showResult = (r, flags, name) => {
    if (flags.has("json")) print(h("pre", null, JSON.stringify(r.result, null, 2)));
    else print(renderResult(r.result, { name }));
  };

  async function runFeature(id, values, flags) {
    const f = await fdetail(id);
    const input2 = { ...defaultsOf(f.fields), ...values };
    say(`running ${id} (${f.title})…`, "mut");
    try {
      const r = await api.run(id, input2);
      last = { id, input: input2, result: r.result, ms: r.ms };
      say(`✓ ${id} finished in ${duration(r.ms)} (run #${r.attempt || "–"})`, "term-ok");
      showResult(r, flags, id);
    } catch (e) {
      last = { id, input: input2, result: null, ms: 0 };
      err(`✗ ${e.message}`);
      if (e.details) print(h("pre", null, JSON.stringify(e.details, null, 2)));
    }
  }

  const need = (cond, usage) => {
    if (!cond) {
      err(`usage: ${usage}`);
      return false;
    }
    return true;
  };
  const asId = (s) => (s || "").toUpperCase();

  const commands = {
    help: () =>
      print(
        h(
          "table",
          null,
          h(
            "tbody",
            null,
            HELP.map(([c, d]) =>
              h("tr", null, h("td", { class: "mono nowrap" }, c), h("td", null, d)),
            ),
          ),
        ),
      ),
    clear: () => screen.replaceChildren(),
    ls: ({ args }) => {
      const q = (args[0] || "").toLowerCase();
      const list = cat.filter(
        (f) => !q || f.lab.toLowerCase() === q || `${f.id} ${f.title}`.toLowerCase().includes(q),
      );
      if (!list.length) return say("No features match.", "mut");
      print(
        h(
          "table",
          null,
          h(
            "tbody",
            null,
            list
              .slice(0, 40)
              .map((f) =>
                h(
                  "tr",
                  null,
                  h("td", { class: "mono nowrap" }, f.id),
                  h("td", null, f.title),
                  h("td", { class: "mut nowrap" }, f.runs ? `${f.runs} runs` : ""),
                ),
              ),
          ),
        ),
      );
      if (list.length > 40) say(`… ${list.length - 40} more. Narrow it with ls <text>.`, "mut");
    },
    info: async ({ args }) => {
      if (!need(FEATURE_ID.test(args[0] || ""), "info IPL-003")) return;
      const id = asId(args[0]);
      if (!byId.has(id)) return err(`No feature ${id}`);
      const f = await fdetail(id);
      print(
        h(
          "div",
          null,
          h("strong", null, `${f.id} · ${f.title}`),
          h("div", { class: "mut" }, `${labName(f.lab)}${f.stateful ? " · stateful" : ""}`),
          h("p", null, f.summary),
          h(
            "table",
            null,
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                ["input", "type", "default"].map((x) => h("th", null, x)),
              ),
            ),
            h(
              "tbody",
              null,
              f.fields.map((x) =>
                h(
                  "tr",
                  null,
                  h("td", { class: "mono" }, x.name),
                  h("td", null, x.type),
                  h(
                    "td",
                    { class: "mono" },
                    x.default === undefined
                      ? ""
                      : typeof x.default === "object"
                        ? JSON.stringify(x.default).slice(0, 60)
                        : String(x.default),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    },
    run: async ({ args, kv, flags }) => {
      if (!need(FEATURE_ID.test(args[0] || ""), "run IPL-003 cidr=10.0.0.0/24 newPrefix=26"))
        return;
      const id = asId(args[0]);
      if (!byId.has(id)) return err(`No feature ${id}`);
      const f = await fdetail(id);
      const b = bindFields(f.fields, kv);
      if (!b.ok)
        return err(
          `Unknown input${b.unknown.length > 1 ? "s" : ""}: ${b.unknown.join(", ")}. Valid: ${f.fields.map((x) => x.name).join(", ")}`,
        );
      await runFeature(id, b.values, flags);
    },
    set: async ({ kv }) => {
      if (!last) return err("Run something first.");
      const f = await fdetail(last.id);
      const b = bindFields(f.fields, kv);
      if (!b.ok) return err(`Unknown input: ${b.unknown.join(", ")}`);
      last.input = { ...last.input, ...b.values };
      say(
        `${last.id} inputs: ${Object.entries(last.input)
          .map(([k, v]) => `${k}=${String(v).replace(/\s+/g, " ").slice(0, 30)}`)
          .join(" ")}`,
        "mut",
      );
    },
    again: async ({ flags }) => {
      if (!last) return err("Nothing to repeat yet.");
      await runFeature(last.id, last.input, flags);
    },
    last: ({ flags }) => {
      if (!last?.result) return err("No result to show.");
      showResult(last, flags, last.id);
    },
    fav: async ({ args }) => {
      if (!need(FEATURE_ID.test(args[0] || ""), "fav IPL-003")) return;
      await api.favourite(asId(args[0]), true);
      say(`★ ${asId(args[0])} added to favourites`, "term-ok");
    },
    unfav: async ({ args }) => {
      if (!need(FEATURE_ID.test(args[0] || ""), "unfav IPL-003")) return;
      await api.favourite(asId(args[0]), false);
      say(`${asId(args[0])} removed from favourites`);
    },
    note: async ({ args }) => {
      if (!need(FEATURE_ID.test(args[0] || "") && args.length > 1, "note IPL-003 text of the note"))
        return;
      const text = args.slice(1).join(" ");
      await api.createNote({
        featureId: asId(args[0]),
        title: text.slice(0, 80),
        body: text,
        tags: ["terminal"],
      });
      say("Note saved to your journal.", "term-ok");
    },
    hist: async ({ args }) => {
      const n = Math.min(50, Math.max(1, Number(args[0]) || 10));
      const r = await api.history({ limit: n });
      if (!r.items.length) return say("No runs yet.", "mut");
      print(
        h(
          "table",
          null,
          h(
            "tbody",
            null,
            r.items.map((x) =>
              h(
                "tr",
                null,
                h("td", { class: x.ok ? "term-ok" : "term-err" }, x.ok ? "✓" : "✗"),
                h("td", { class: "mono" }, x.featureId),
                h("td", null, x.title),
                h("td", { class: "mut nowrap" }, relTime(x.at)),
              ),
            ),
          ),
        ),
      );
    },
    open: ({ args }) => {
      if (!need(FEATURE_ID.test(args[0] || ""), "open IPL-003")) return;
      navigate(`/feature/${asId(args[0])}`);
    },
    stats: async () => {
      const o = await api.overview();
      say(
        `Level ${o.level.level} · ${o.xp} XP · ${o.stats.totalRuns} runs · ${o.stats.featuresTried}/${o.stats.featuresTotal} features · streak ${o.stats.streak.current} d · ${o.reviews.due} review(s) due`,
      );
    },
    timer: async ({ args }) => {
      const a = args[0] || "show";
      if (a === "start") {
        timerStart();
        say("Timer started.", "term-ok");
      } else if (a === "pause") {
        timerPause();
        say(`Paused at ${clock(elapsedSeconds())}.`);
      } else if (a === "stop") {
        const n = await timerStop();
        say(
          n >= 5 ? `Saved ${Math.round(n / 60)} minute(s) of study time.` : "Nothing to save yet.",
        );
      } else say(`Timer: ${clock(elapsedSeconds())}`);
    },
    goto: ({ args }) => {
      const p = (args[0] || "").toLowerCase();
      if (!PAGES.includes(p)) return err(`Unknown page. Try: ${PAGES.join(", ")}`);
      navigate(`/${p === "labs" ? "labs" : p}`);
    },
  };

  async function exec(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    echo(trimmed);
    if (cmdHistory[cmdHistory.length - 1] !== trimmed) {
      cmdHistory = [...cmdHistory, trimmed].slice(-60);
      save("terminal.history", cmdHistory);
    }
    hi = cmdHistory.length;
    let parsed;
    try {
      parsed = parseCommand(trimmed);
    } catch (e) {
      return err(e.message);
    }
    const fn = commands[parsed.cmd];
    if (!fn) return err(`Unknown command “${parsed.cmd}”. Type help.`);
    try {
      await fn(parsed);
    } catch (e) {
      err(e.message || String(e));
    }
  }

  input.addEventListener("keydown", async (e) => {
    if (e.key === "Enter") {
      const v = input.value;
      input.value = "";
      input.disabled = true;
      await exec(v);
      input.disabled = false;
      input.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (hi > 0) input.value = cmdHistory[--hi];
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      input.value = hi < cmdHistory.length - 1 ? cmdHistory[++hi] : ((hi = cmdHistory.length), "");
    } else if (e.key === "Tab") {
      e.preventDefault();
      const c = complete(input.value, ids);
      if (!c.options.length) return;
      const common = commonPrefix(c.options.map((o) => (o === o.toUpperCase() ? o : o)));
      const base = input.value.slice(0, input.value.length - c.prefix.length);
      if (c.options.length === 1) input.value = `${base}${c.options[0]} `;
      else {
        input.value = base + (common.length > c.prefix.length ? common : c.prefix);
        say(c.options.slice(0, 20).join("   "), "mut");
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      screen.replaceChildren();
    }
  });

  say(`MAU lab terminal. ${ids.length} features available. Type help for commands.`, "mut");
  setTimeout(() => input.focus(), 50);
  return wrap;
}
