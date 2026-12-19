// Portfolio of evidence: submissions with version history (EVL-004), registered files (EVL-005)
// and the signed manifest (EVL-010). All three are existing VTL services; this page drives them.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { diffLines, renderLineDiff, stats } from "../lib/diff.mjs";
import { openModal } from "../lib/modal.mjs";
import { readFileBase64, readFileText, download, copyText } from "../lib/util.mjs";
import { bytes, dateTime, relTime, plural } from "../lib/format.mjs";
import { ok as toastOk, fail as toastFail, warn as toastWarn } from "../lib/toast.mjs";
import { jsonTree } from "../lib/result.mjs";
import { setBusy } from "../lib/dom.mjs";
import { emptyState, pageHead, statCard, tabs } from "../components/ui.mjs";

export const title = "Portfolio";
const MAX_FILE = 1_400_000;

export async function render(ctx) {
  let p = await api.portfolio();
  let tab = ctx.query.tab || "submissions";
  const body = h("div");
  const wrap = h("div", { class: "page" });

  async function reload() {
    p = await api.portfolio();
    draw();
  }

  // ---- submissions ----
  async function showDiff(taskId, vA, vB) {
    try {
      const r = await api.run("EVL-004", { action: "diff", taskId, vA, vB });
      const lines = [
        ...r.result.removed.map((t) => ({ op: "-", text: t })),
        ...r.result.added.map((t) => ({ op: "+", text: t })),
      ];
      openModal({
        title: `${taskId}: v${vA} → v${vB}`,
        wide: true,
        body: h(
          "div",
          { class: "stack" },
          h(
            "p",
            null,
            `${r.result.added.length} line(s) added, ${r.result.removed.length} removed, ${r.result.unchangedLines} unchanged.`,
          ),
          lines.length
            ? renderLineDiff(lines)
            : h("div", { class: "callout" }, "No line differences."),
        ),
        actions: [{ label: "Close", primary: true }],
      });
    } catch (e) {
      toastFail("Could not compare", e.message);
    }
  }
  function newSubmission() {
    const task = h("input", {
      class: "input",
      id: "s-task",
      placeholder: "e.g. IPL-048-evidence",
      pattern: "[\\w.-]{1,60}",
      value: "",
    });
    const note = h("input", {
      class: "input",
      id: "s-note",
      placeholder: "What changed in this version?",
    });
    const text = h("textarea", {
      class: "textarea",
      id: "s-text",
      rows: 10,
      placeholder: "Paste or type your evidence, or load a text file…",
    });
    const file = h("input", {
      type: "file",
      class: "sr-only",
      id: "s-file",
      accept: ".txt,.md,.csv,.log,.json",
      onChange: async (e) => {
        const f = e.target.files[0];
        if (f) {
          if (f.size > MAX_FILE) {
            toastWarn("File too large", "Keep text evidence under 1.4 MB.");
            return;
          }
          text.value = await readFileText(f);
        }
      },
    });
    const err = h("div", { class: "field-error", role: "alert" });
    openModal({
      title: "Submit work",
      wide: true,
      body: h(
        "div",
        null,
        h(
          "div",
          { class: "grid cols-2" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "s-task" }, "Task name"),
            task,
            h("div", { class: "hint" }, "Reuse a name to add a new version."),
          ),
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "s-note" }, "Version note"),
            note,
          ),
        ),
        h(
          "div",
          { class: "field" },
          h(
            "div",
            { class: "row between" },
            h("label", { class: "label", for: "s-text" }, "Content"),
            h(
              "label",
              { class: "btn sm", for: "s-file" },
              icon("upload", { size: 14 }),
              "Load file",
              file,
            ),
          ),
          text,
        ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Submit",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            try {
              const r = await api.run("EVL-004", {
                action: "submit",
                taskId: task.value.trim(),
                content: text.value,
                note: note.value || "Submission",
                maxVersions: 10,
              });
              close();
              toastOk(`Submitted as version ${r.result.version}`, `Receipt ${r.result.receipt}`);
              await reload();
            } catch (er) {
              err.textContent = er.message;
            }
            return false;
          },
        },
      ],
    });
  }
  function submissions() {
    if (!p.submissions.length)
      return emptyState({
        iconName: "folder",
        title: "No submissions yet",
        body: "Save a lab result as evidence from the workbench, or submit your own work here.",
        action: h("button", { class: "btn primary", onClick: newSubmission }, "Submit work"),
      });
    return h(
      "div",
      { class: "stack" },
      p.submissions.map((s) =>
        h(
          "div",
          { class: "card" },
          h(
            "div",
            { class: "card-head" },
            h("h2", { class: "mono" }, s.taskId),
            h(
              "span",
              {
                class: [
                  "badge",
                  s.status === "competent" ? "ok" : s.status === "submitted" ? "warn" : "",
                ],
              },
              s.status,
            ),
            h("span", { class: "small mut" }, plural(s.versions.length, "version")),
          ),
          h(
            "ul",
            { class: "list" },
            [...s.versions]
              .reverse()
              .map((v, i, arr) =>
                h(
                  "li",
                  { class: "list-item" },
                  h("span", { class: "badge brand" }, `v${v.v}`),
                  h(
                    "div",
                    { class: "grow" },
                    h("div", { class: "truncate" }, v.note || "Submission"),
                    h(
                      "div",
                      { class: "meta mono" },
                      `sha ${v.sha} · ${bytes(v.bytes)} · ${dateTime(v.at)}`,
                    ),
                    h("div", { class: "meta truncate" }, v.preview),
                  ),
                  arr[i + 1] &&
                    h(
                      "button",
                      { class: "btn sm", onClick: () => showDiff(s.taskId, arr[i + 1].v, v.v) },
                      "Diff v" + arr[i + 1].v,
                    ),
                ),
              ),
          ),
          s.feedback?.length
            ? h(
                "div",
                { class: "card-foot stack-sm" },
                s.feedback.map((f) =>
                  h(
                    "div",
                    { class: ["feedback", f.decision === "competent" ? "accept" : "revise"] },
                    h("strong", null, f.decision),
                    ` — ${f.comments || ""}`,
                  ),
                ),
              )
            : null,
        ),
      ),
    );
  }

  // ---- evidence ----
  function register() {
    const name = h("input", { class: "input", id: "e-name", placeholder: "e.g. ping-test.txt" });
    const cls = h(
      "select",
      { class: "select", id: "e-cls" },
      ["workplace-log", "practical-output", "certificate", "photo", "report", "other"].map((x) =>
        h("option", null, x),
      ),
    );
    const text = h("textarea", {
      class: "textarea",
      id: "e-text",
      rows: 6,
      placeholder:
        "Paste text evidence, or choose a file (text, PDF, PNG, JPEG, ZIP up to 1.4 MB).",
    });
    let b64 = "";
    const fileInfo = h("span", { class: "small mut" });
    const file = h("input", {
      type: "file",
      class: "sr-only",
      id: "e-file",
      onChange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > MAX_FILE) {
          toastWarn("File too large", "Files up to 1.4 MB can be registered here.");
          e.target.value = "";
          return;
        }
        name.value = f.name.replace(/[^\w .()-]/g, "_");
        b64 = await readFileBase64(f);
        text.value = "";
        text.disabled = true;
        fileInfo.textContent = `${f.name} · ${bytes(f.size)}`;
      },
    });
    const err = h("div", { class: "field-error", role: "alert" });
    openModal({
      title: "Register evidence",
      wide: true,
      body: h(
        "div",
        null,
        h(
          "p",
          { class: "mut-2" },
          "The platform records a SHA-256 fingerprint, detects the true file type, scans text for personal data and warns about duplicates.",
        ),
        h(
          "div",
          { class: "grid cols-2" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "e-name" }, "File name"),
            name,
          ),
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "e-cls" }, "Type of evidence"),
            cls,
          ),
        ),
        h(
          "div",
          { class: "field" },
          h(
            "div",
            { class: "row between" },
            h("label", { class: "label", for: "e-text" }, "Content"),
            h(
              "label",
              { class: "btn sm", for: "e-file" },
              icon("upload", { size: 14 }),
              "Choose file",
              file,
            ),
          ),
          text,
          fileInfo,
        ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Register",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            try {
              const r = await api.run("EVL-005", {
                action: "register",
                name: name.value.trim(),
                text: text.value,
                base64: b64,
                classification: cls.value,
              });
              close();
              await reload();
              showEvidenceResult(r.result);
            } catch (er) {
              err.textContent = er.message;
            }
            return false;
          },
        },
      ],
    });
  }
  function showEvidenceResult(r) {
    openModal({
      title: `Registered: ${r.name}`,
      wide: true,
      body: h(
        "div",
        { class: "stack" },
        r.redactionRequired &&
          h(
            "div",
            { class: "callout warn" },
            h("strong", null, "Personal data found"),
            `${r.piiFindings.length} item(s) look like personal data. Redact before you share this file.`,
          ),
        r.extensionMismatch && h("div", { class: "callout warn" }, r.extensionMismatch),
        r.duplicateOfOtherLearner && h("div", { class: "callout warn" }, r.duplicateOfOtherLearner),
        h(
          "div",
          { class: "kv-grid" },
          [
            ["Type", r.detectedType],
            ["Size", bytes(r.bytes)],
            ["Classification", r.classification],
          ].map(([k, v]) =>
            h("div", { class: "kv" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v)),
          ),
        ),
        h(
          "div",
          null,
          h("h4", null, "SHA-256"),
          h("code", { style: { wordBreak: "break-all" } }, r.sha256),
        ),
        r.piiFindings.length
          ? h(
              "div",
              null,
              h("h4", null, "Findings"),
              h(
                "ul",
                null,
                r.piiFindings.map((x) =>
                  h("li", null, `${x.kind} at position ${x.position}: ${x.preview}`),
                ),
              ),
            )
          : null,
        h("p", { class: "small mut" }, r.tamperEvidence),
      ),
      actions: [{ label: "Close", primary: true }],
    });
  }
  function evidence() {
    if (!p.evidence.length)
      return emptyState({
        iconName: "file",
        title: "No registered evidence",
        body: "Register logbook pages, photos, certificates or practical outputs to get a tamper-evident fingerprint.",
        action: h("button", { class: "btn primary", onClick: register }, "Register evidence"),
      });
    return h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          null,
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              ["Name", "Type", "Size", "Class", "Registered", "SHA-256"].map((x) =>
                h("th", null, x),
              ),
            ),
          ),
          h(
            "tbody",
            null,
            p.evidence.map((e) =>
              h(
                "tr",
                null,
                h("td", null, e.name),
                h("td", null, e.detectedType),
                h("td", { class: "num" }, bytes(e.bytes)),
                h("td", null, e.classification),
                h("td", null, relTime(e.registeredAt)),
                h(
                  "td",
                  null,
                  h("code", { title: e.sha256 }, e.sha256.slice(0, 16)),
                  " ",
                  h(
                    "button",
                    {
                      class: "btn sm icon ghost",
                      "aria-label": "Copy full hash",
                      onClick: async () => {
                        await copyText(e.sha256);
                        toastOk("Hash copied");
                      },
                    },
                    icon("copy", { size: 13 }),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  // ---- manifest ----
  let manifestOut = null;
  const manifestHost = h("div");
  async function exportManifest(btn) {
    setBusy(btn, true, "Signing…");
    try {
      const r = await api.run("EVL-010", { action: "export" });
      manifestOut = r.result.manifest;
      drawManifest();
      toastOk("Manifest created", `${r.result.entries} entries`);
    } catch (e) {
      toastFail("Cannot export yet", e.message);
    } finally {
      setBusy(btn, false);
    }
  }
  async function verify(manifest) {
    try {
      const r = await api.run("EVL-010", { action: "verify", manifest });
      const v = r.result;
      openModal({
        title: "Verification result",
        body: h(
          "div",
          { class: "stack" },
          h(
            "div",
            {
              class: [
                "callout",
                v.signatureValid && v.merkleRootValid && !v.entriesNotFoundInWorkspace.length
                  ? "ok"
                  : "bad",
              ],
            },
            h("strong", null, v.verdict),
          ),
          jsonTree(v),
        ),
        actions: [{ label: "Close", primary: true }],
      });
    } catch (e) {
      toastFail("Could not verify", e.message);
    }
  }
  function drawManifest() {
    const exp = h(
      "button",
      { class: "btn primary", onClick: (e) => exportManifest(e.currentTarget) },
      icon("shield", { size: 14 }),
      "Create signed manifest",
    );
    const pick = h("input", {
      type: "file",
      class: "sr-only",
      id: "m-file",
      accept: ".json",
      onChange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          await verify(JSON.parse(await readFileText(f)));
        } catch {
          toastFail("Not a manifest", "That file is not valid JSON.");
        }
        e.target.value = "";
      },
    });
    manifestHost.replaceChildren(
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-body stack" },
          h(
            "p",
            null,
            "A manifest lists every submission version and registered file with a Merkle root and a signature. Keep a copy: if anything changes later, verification fails.",
          ),
          h(
            "div",
            { class: "row" },
            exp,
            h(
              "label",
              { class: "btn", for: "m-file" },
              icon("upload", { size: 14 }),
              "Verify a manifest file",
              pick,
            ),
          ),
          manifestOut &&
            h(
              "div",
              { class: "stack-sm" },
              h(
                "div",
                { class: "callout ok" },
                h("strong", null, "Manifest ready"),
                `${manifestOut.entries.length} entries · root ${manifestOut.merkleRoot.slice(0, 16)}…`,
              ),
              h(
                "div",
                { class: "row" },
                h(
                  "button",
                  {
                    class: "btn",
                    onClick: () =>
                      download(
                        `portfolio-manifest-${manifestOut.generatedAt.slice(0, 10)}.json`,
                        JSON.stringify(manifestOut, null, 2),
                        "application/json",
                      ),
                  },
                  icon("download", { size: 14 }),
                  "Download",
                ),
                h("button", { class: "btn", onClick: () => verify(manifestOut) }, "Verify now"),
              ),
              jsonTree(manifestOut, { open: 0 }),
            ),
        ),
      ),
    );
  }
  drawManifest();

  function draw() {
    const tabBar = tabs(
      [
        { id: "submissions", label: "Submissions", count: p.totals.submissions },
        { id: "evidence", label: "Evidence files", count: p.totals.evidence },
        { id: "manifest", label: "Manifest" },
      ],
      tab,
      (t) => {
        tab = t;
        draw();
      },
    );
    body.replaceChildren(
      tabBar,
      tab === "submissions" ? submissions() : tab === "evidence" ? evidence() : manifestHost,
    );
  }
  draw();
  wrap.append(
    pageHead({
      title: "Portfolio",
      sub: "Evidence of what you can do, with tamper-evident fingerprints. Trainers assess from here.",
      actions: [
        h(
          "button",
          { class: "btn", onClick: register },
          icon("plus", { size: 14 }),
          "Register evidence",
        ),
        h(
          "button",
          { class: "btn primary", onClick: newSubmission },
          icon("upload", { size: 14 }),
          "Submit work",
        ),
      ],
    }),
    h(
      "div",
      { class: "grid cols-4 mb-4" },
      statCard({ label: "Submissions", value: p.totals.submissions, iconName: "folder" }),
      statCard({ label: "Versions", value: p.totals.versions, iconName: "layers" }),
      statCard({ label: "Evidence files", value: p.totals.evidence, iconName: "file" }),
      statCard({ label: "Competent", value: p.totals.competent, iconName: "award" }),
    ),
    body,
  );
  return wrap;
}
