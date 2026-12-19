import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { applyPrefs } from "../lib/theme.mjs";
import { save } from "../lib/storage.mjs";
import { download } from "../lib/util.mjs";
import { labName } from "../lib/format.mjs";
import { confirmDialog } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { startTour } from "../components/tour.mjs";
import { t, LANGS, setLang } from "../lib/i18n.mjs";
import { pageHead } from "../components/ui.mjs";

export const title = "Settings";

const toggle = (id, label, checked, onChange, hint) =>
  h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "switch" },
      h("input", { type: "checkbox", id, checked, onChange: (e) => onChange(e.target.checked) }),
      h("span", { class: "track" }),
      h("span", null, label),
    ),
    hint && h("div", { class: "hint" }, hint),
  );

const setMute = (cur, type, muted) =>
  muted ? [...new Set([...cur, type])] : cur.filter((x) => x !== type);

export async function render() {
  const { user, profile: p0, goals: g0, labs } = await api.profile();
  let profile = { ...p0 };
  const goals = { ...g0 };

  async function savePrefs(patch, msg) {
    try {
      const r = await api.saveProfile(patch);
      profile = r.profile;
      app.set({ profile });
      applyPrefs({
        theme: profile.theme,
        density: profile.density,
        reducedMotion: profile.reducedMotion,
        fontScale: profile.fontScale,
        contrast: profile.contrast,
        font: profile.font,
      });
      save("theme", profile.theme);
      save("lang", profile.lang);
      if (msg) toastOk(msg);
    } catch (e) {
      toastFail("Could not save", e.message);
    }
  }

  const nameIn = h("input", {
    class: "input",
    id: "dn",
    value: profile.displayName,
    maxlength: 60,
    placeholder: user.name,
  });
  const sel = (id, opts, val, fn) =>
    h(
      "select",
      { class: "select", id, onChange: (e) => fn(e.target.value) },
      opts.map(([v, l]) => h("option", { value: v, selected: v === val }, l)),
    );

  const goalIn = (key, label, min, max, step = 1) => {
    const inp = h("input", {
      class: "input",
      id: `g-${key}`,
      type: "number",
      min,
      max,
      step,
      value: goals[key],
    });
    return h(
      "div",
      { class: "field" },
      h("label", { class: "label", for: `g-${key}` }, label),
      inp,
      h("div", { class: "hint" }, `Between ${min} and ${max}`),
      inp.addEventListener("change", async () => {
        try {
          const g = await api.setGoals({ [key]: Number(inp.value) });
          Object.assign(goals, g);
          toastOk("Goal saved");
        } catch (e) {
          toastFail("Not saved", e.message);
          inp.value = goals[key];
        }
      }) || null,
    );
  };

  const exportData = async (btn) => {
    try {
      const d = await api.exportAll();
      download(
        `vtl-my-data-${d.exportedAt.slice(0, 10)}.json`,
        JSON.stringify(d, null, 2),
        "application/json",
      );
      toastOk("Data exported", `${d.runs.length} runs, ${d.notes.length} notes`);
    } catch (e) {
      toastFail("Export failed", e.message);
    }
  };

  return h(
    "div",
    { class: "page narrow" },
    pageHead({ title: "Settings", sub: "Everything here applies only to your account." }),
    h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Profile")),
        h(
          "div",
          { class: "card-body" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "dn" }, "Display name"),
            nameIn,
            h(
              "div",
              { class: "hint" },
              `Signed in as ${user.id} (${user.role}). Leave blank to use ${user.name}.`,
            ),
          ),
          h(
            "button",
            {
              class: "btn primary",
              onClick: () => savePrefs({ displayName: nameIn.value }, "Profile saved"),
            },
            "Save name",
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Appearance")),
        h(
          "div",
          { class: "card-body" },
          h(
            "div",
            { class: "grid cols-2" },
            h(
              "div",
              { class: "field" },
              h("label", { class: "label", for: "th" }, "Theme"),
              sel(
                "th",
                [
                  ["system", "Match my device"],
                  ["light", "Light"],
                  ["dark", "Dark"],
                ],
                profile.theme,
                (v) => savePrefs({ theme: v }),
              ),
            ),
            h(
              "div",
              { class: "field" },
              h("label", { class: "label", for: "dd" }, "Density"),
              sel(
                "dd",
                [
                  ["comfortable", "Comfortable"],
                  ["compact", "Compact"],
                ],
                profile.density,
                (v) => savePrefs({ density: v }),
              ),
            ),
          ),
          h(
            "div",
            { class: "grid cols-2" },
            h(
              "div",
              { class: "field" },
              h("label", { class: "label", for: "ct" }, t("set.contrast")),
              sel(
                "ct",
                [
                  ["normal", t("set.normalContrast")],
                  ["high", t("set.highContrast")],
                ],
                profile.contrast,
                (v) => savePrefs({ contrast: v }),
              ),
            ),
            h(
              "div",
              { class: "field" },
              h("label", { class: "label", for: "ff" }, t("set.font")),
              sel(
                "ff",
                [
                  ["system", t("set.systemFont")],
                  ["readable", t("set.readable")],
                ],
                profile.font,
                (v) => savePrefs({ font: v }),
              ),
            ),
          ),
          h(
            "div",
            { class: "field" },
            h(
              "label",
              { class: "label", for: "fs" },
              `${t("set.fontSize")}: `,
              h("span", { id: "fs-val" }, `${profile.fontScale}%`),
            ),
            h("input", {
              type: "range",
              id: "fs",
              min: 85,
              max: 160,
              step: 5,
              value: profile.fontScale,
              onInput: (e) => {
                document.getElementById("fs-val").textContent = `${e.target.value}%`;
                applyPrefs({ fontScale: Number(e.target.value) });
              },
              onChange: (e) => savePrefs({ fontScale: Number(e.target.value) }),
            }),
            h("div", { class: "hint" }, "Changes apply straight away across the whole app."),
          ),
          toggle(
            "rm",
            "Reduce motion",
            profile.reducedMotion,
            (v) => savePrefs({ reducedMotion: v }),
            "Turns off animations and smooth scrolling.",
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, t("set.language"))),
        h(
          "div",
          { class: "card-body" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "lg" }, t("set.language")),
            sel("lg", Object.entries(LANGS), profile.lang, async (v) => {
              await savePrefs({ lang: v });
              setLang(v);
              window.location.reload();
            }),
            h(
              "div",
              { class: "hint" },
              "Applies to menus, the dashboard and common buttons. Lab content stays in English. Kiswahili is a first translation and may change.",
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Notifications")),
        h(
          "div",
          { class: "card-body" },
          toggle(
            "mu-ach",
            "Tell me when I unlock an achievement",
            !profile.mutedTypes.includes("achievement"),
            (on) => savePrefs({ mutedTypes: setMute(profile.mutedTypes, "achievement", !on) }),
          ),
          toggle(
            "mu-dig",
            "Send me a weekly summary",
            !profile.mutedTypes.includes("digest"),
            (on) => savePrefs({ mutedTypes: setMute(profile.mutedTypes, "digest", !on) }),
          ),
          h(
            "p",
            { class: "small mut", style: { margin: 0 } },
            "Task, trainer feedback and deadline notices are always delivered.",
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Study goals")),
        h(
          "div",
          { class: "card-body" },
          h(
            "div",
            { class: "grid cols-3" },
            goalIn("weeklyRuns", "Runs per week", 1, 500),
            goalIn("weeklyFeatures", "Different features per week", 1, 100),
            goalIn("dailyMinutes", "Minutes per day", 5, 600, 5),
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Browsing")),
        h(
          "div",
          { class: "card-body" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "dl" }, "Open the catalogue on"),
            sel(
              "dl",
              [["ALL", "All labs"], ...labs.map((l) => [l, labName(l)])],
              profile.defaultLab,
              (v) => savePrefs({ defaultLab: v }, "Saved"),
            ),
          ),
          h(
            "div",
            { class: "row" },
            h(
              "button",
              { class: "btn", onClick: startTour },
              icon("compass", { size: 14 }),
              "Replay the tour",
            ),
            h(
              "span",
              { class: "small mut" },
              `Time zone offset in use: UTC${profile.tzOffsetMin <= 0 ? "+" : "-"}${Math.abs(profile.tzOffsetMin / 60)}`,
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Your data")),
        h(
          "div",
          { class: "card-body stack-sm" },
          h(
            "p",
            { class: "mut-2" },
            "Download everything the lab keeps about you as one JSON file: profile, notes, presets, plan, review schedule, achievements and run history.",
          ),
          h(
            "div",
            null,
            h(
              "button",
              { class: "btn", onClick: exportData },
              icon("download", { size: 14 }),
              "Download my data",
            ),
          ),
          h("div", { class: "divider" }),
          h(
            "p",
            { class: "mut-2" },
            "Clearing run history removes saved inputs of past runs. Progress and notes stay.",
          ),
          h(
            "div",
            null,
            h(
              "button",
              {
                class: "btn danger",
                onClick: async () => {
                  if (
                    await confirmDialog({
                      title: "Clear all run history?",
                      message: "This cannot be undone.",
                      confirmLabel: "Clear history",
                      danger: true,
                    })
                  ) {
                    try {
                      await api.clearHistory();
                      toastOk("Run history cleared");
                    } catch (e) {
                      toastFail("Failed", e.message);
                    }
                  }
                },
              },
              icon("trash", { size: 14 }),
              "Clear run history",
            ),
          ),
        ),
      ),
    ),
  );
}
