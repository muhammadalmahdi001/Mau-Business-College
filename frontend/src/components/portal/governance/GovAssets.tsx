// A60 GOV001-GOV012 — what data the college holds and who answers for it: the data asset register with a class for each, owners and stewards, assets nobody owns, quality rules, validation runs with a trend, and lineage (where data flows).
// Real routes (under /registry-gov38): GET|POST /assets, POST /assets/seed, GET /assets/summary, POST /assets/:id/owner, POST /assets/:id/owner/transfer, POST /assets/:id/steward, GET /assets-unowned,
// GET /owners/mine, GET /stewards/mine, GET|POST /quality/rules, POST /quality/rules/:code/toggle, DELETE /quality/rules/:code, GET /quality/catalogue, POST /validation/run, GET /validation/history, GET /validation/trend,
// GET|POST /lineage, GET /lineage/:id/trace?direction=, DELETE /lineage/:id.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Pick } from "../ui52";
import {
  Banner,
  ColumnChart,
  DataTable,
  Hint,
  asArr,
  bool,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, Tally, idOf, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, RowGrid, Select, State, listIn, sortBy, tallyBy } from "../ui60";

const B = "/registry-gov38";
const CLASSES = [
  { id: "public", label: "Public", note: "Safe to publish." },
  { id: "internal", label: "Internal", note: "For staff only." },
  { id: "confidential", label: "Confidential", note: "Needs a reason to see." },
  { id: "restricted", label: "Restricted", note: "Tightly controlled." },
];
const DOMAINS = [
  "admissions",
  "learning",
  "assessment",
  "finance",
  "hr",
  "library",
  "support",
  "security",
  "other",
].map((d) => ({ id: d, label: d === "hr" ? "Human resources" : d[0].toUpperCase() + d.slice(1) }));
const classTone = (c: string) =>
  (c === "restricted"
    ? "danger"
    : c === "confidential"
      ? "warn"
      : c === "internal"
        ? "neutral"
        : "ok") as "danger" | "warn" | "neutral" | "ok";
const RULE_WORDS: Record<string, string> = {
  required: "Must be filled in",
  regex: "Must match a pattern",
  range: "Must be within a range",
  unique: "Must be unique",
  max_length: "Must not be too long",
  one_of: "Must be one of a list",
};
const SEV = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "critical", label: "Critical" },
];

/* ---------- assets ---------- */
function AssetRow({
  a,
  people,
  onChanged,
}: {
  a: Rec;
  people: ReturnType<typeof useDirectory>["people"];
  onChanged: () => void;
}) {
  const id = idOf(a);
  const act = useAction(onChanged);
  const [who, setWho] = useState("");
  const [mode, setMode] = useState<"" | "owner" | "transfer" | "steward">("");
  const name = (uid: string) =>
    uid
      ? (people.find((p) => p.id === uid)?.label.split(" · ")[0] ?? `Person ${uid.slice(0, 6)}`)
      : "";
  const send = async () => {
    const path = mode === "owner" ? "owner" : mode === "transfer" ? "owner/transfer" : "steward";
    if (
      await act.run(
        `${B}/assets/${encodeURIComponent(id)}/${path}`,
        "POST",
        { userId: who },
        "Saved.",
      )
    ) {
      setWho("");
      setMode("");
    }
  };
  return (
    <div className="space-y-2">
      <p className="text-sm">{pick(a, "description")}</p>
      <div className="flex flex-wrap gap-3 text-sm">
        <span>
          Owner: <strong>{pick(a, "owner") ? name(pick(a, "owner")) : "nobody"}</strong>
        </span>
        <span>
          Steward: <strong>{pick(a, "steward") ? name(pick(a, "steward")) : "nobody"}</strong>
        </span>
        {pick(a, "system") && <span className="text-ink/60">Kept in {pick(a, "system")}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!pick(a, "owner") ? (
          <Go quiet onClick={() => setMode(mode === "owner" ? "" : "owner")}>
            Give it an owner
          </Go>
        ) : (
          <Go quiet onClick={() => setMode(mode === "transfer" ? "" : "transfer")}>
            Hand to a new owner
          </Go>
        )}
        <Go quiet onClick={() => setMode(mode === "steward" ? "" : "steward")}>
          {pick(a, "steward") ? "Change steward" : "Give it a steward"}
        </Go>
      </div>
      {mode && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1">
            <PersonPicker
              labelText={mode === "steward" ? "Steward" : "Owner"}
              value={who}
              onChange={setWho}
              people={people}
              ok
            />
          </div>
          <Go onClick={send} busy={act.busy} disabled={!who}>
            Save
          </Go>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function AssetsPanel() {
  const dir = useDirectory();
  const [domain, setDomain] = useState("");
  const q = useGet<unknown>(`${B}/assets${domain ? `?domain=${encodeURIComponent(domain)}` : ""}`);
  const sum = useGet<Rec>(`${B}/assets/summary`);
  const unowned = useGet<unknown>(`${B}/assets-unowned`);
  const act = useAction(() => {
    q.reload();
    sum.reload();
    unowned.reload();
  });
  const [open, setOpen] = useState("");
  const [name, setName] = useState("");
  const [dom, setDom] = useState("learning");
  const [cls, setCls] = useState("internal");
  const [desc, setDesc] = useState("");
  const [system, setSystem] = useState("");
  const rows = sortBy(listIn(q.data), "name");
  const byClass = rec(sum.data?.byClassification);
  const un = listIn(unowned.data);
  return (
    <div className="space-y-4">
      <Loaded q={sum}>
        {() => (
          <FigureRow>
            <Figure label="Data assets" value={num(sum.data?.assets)} />
            <Figure
              label="Restricted"
              value={num(byClass.restricted)}
              tone={num(byClass.restricted) ? "danger" : undefined}
            />
            <Figure
              label="Confidential"
              value={num(byClass.confidential)}
              tone={num(byClass.confidential) ? "warn" : undefined}
            />
            <Figure label="With no owner" value={un.length} tone={un.length ? "warn" : "ok"} />
          </FigureRow>
        )}
      </Loaded>
      {un.length > 0 && (
        <Banner tone="warn" title="Some data has nobody answering for it">
          {un
            .slice(0, 6)
            .map((u) => pick(u, "name"))
            .join(", ")}
          {un.length > 6 ? ` and ${un.length - 6} more` : ""}. Give each an owner below.
        </Banner>
      )}
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Domain">
            <Chip on={domain === ""} onClick={() => setDomain("")}>
              All areas
            </Chip>
            {DOMAINS.map((d) => (
              <Chip key={d.id} on={domain === d.id} onClick={() => setDomain(d.id)}>
                {d.label}
              </Chip>
            ))}
          </div>
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={rows}
                empty="No assets are registered here yet."
                title={(r) => pick(r, "name")}
                status={(r) => pick(r, "classification")}
                meta={(r) => [
                  {
                    k: "Area",
                    v: DOMAINS.find((d) => d.id === pick(r, "domain"))?.label ?? pick(r, "domain"),
                  },
                  { k: "Owner", v: pick(r, "owner") ? "Assigned" : "None" },
                ]}
                body={(r) =>
                  open === idOf(r) ? (
                    <AssetRow
                      a={r}
                      people={dir.people}
                      onChanged={() => {
                        q.reload();
                        sum.reload();
                        unowned.reload();
                      }}
                    />
                  ) : null
                }
                actions={(r) => (
                  <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                    {open === idOf(r) ? "Close" : "Open"}
                  </Go>
                )}
              />
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
        </div>
        <div className="space-y-4">
          <FormCard
            title="Register an asset"
            submit="Save asset"
            busy={act.busy}
            disabled={name.trim().length < 3 || desc.trim().length < 10}
            onSubmit={async () => {
              if (
                await act.run(
                  `${B}/assets`,
                  "POST",
                  {
                    name: name.trim(),
                    domain: dom,
                    classification: cls,
                    description: desc.trim(),
                    ...(system.trim() ? { system: system.trim() } : {}),
                  },
                  "Asset saved.",
                )
              ) {
                setName("");
                setDesc("");
                setSystem("");
              }
            }}
          >
            <Field label="Name" value={name} onChange={setName} required max={120} />
            <Select label="Area" value={dom} onChange={setDom} options={DOMAINS} />
            <div>
              <p className="text-sm font-medium">How sensitive is it?</p>
              <div className="mt-1 space-y-1" role="radiogroup" aria-label="Classification">
                {CLASSES.map((c) => (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-start gap-2 border p-2 text-sm ${cls === c.id ? "border-navy bg-cream" : "border-line bg-white"}`}
                  >
                    <input
                      type="radio"
                      name="a60-class"
                      className="mt-1"
                      checked={cls === c.id}
                      onChange={() => setCls(c.id)}
                    />
                    <span>
                      <span className="font-medium">{c.label}</span>{" "}
                      <span className="text-ink/60">{c.note}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <Field
              label="What it is"
              value={desc}
              onChange={setDesc}
              area
              rows={3}
              max={500}
              required
              hint="At least 10 characters."
            />
            <Field label="Where it is kept" value={system} onChange={setSystem} max={120} />
          </FormCard>
          <Panel
            title="Fill the register from the field inventory"
            note="Creates an asset for each model found in the field inventory. Safe to repeat."
          >
            <Go
              quiet
              onClick={() =>
                act.run(`${B}/assets/seed`, "POST", undefined, "The register was filled in.")
              }
              busy={act.busy}
            >
              Fill the register
            </Go>
          </Panel>
          <Tally
            items={tallyBy(rows, (r) => pick(r, "classification")).map((t) => ({
              k: t.label,
              v: t.value,
              tone: classTone(t.label.toLowerCase()),
            }))}
          />
        </div>
      </div>
    </div>
  );
}

/* ---------- my assets ---------- */
function MineePanel() {
  const own = useGet<unknown>(`${B}/owners/mine`);
  const stew = useGet<unknown>(`${B}/stewards/mine`);
  const o = listIn(own.data);
  const s = listIn(stew.data);
  const list = (rows: Rec[], empty: string) =>
    rows.length === 0 ? (
      <p className="text-sm text-ink/60">{empty}</p>
    ) : (
      <ul className="space-y-1">
        {rows.map((r, i) => (
          <li
            key={idOf(r) || i}
            className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2 text-sm"
          >
            <span className="font-medium">{pick(rec(r.asset), "name") || pick(r, "name")}</span>
            <State
              tone={classTone(pick(rec(r.asset), "classification") || pick(r, "classification"))}
            >
              {pick(rec(r.asset), "classification") || pick(r, "classification") || "—"}
            </State>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title="Data I own" hint="You answer for who may use it and how long it is kept.">
        <Loaded q={own}>{() => list(o, "You do not own any data assets.")}</Loaded>
      </Block>
      <Block title="Data I look after" hint="As steward you keep it accurate and tidy.">
        <Loaded q={stew}>{() => list(s, "You are not a steward of any data asset.")}</Loaded>
      </Block>
    </div>
  );
}

/* ---------- quality ---------- */
function QualityPanel() {
  const cat = useGet<Rec>(`${B}/quality/catalogue`);
  const [entity, setEntity] = useState("student");
  const rulesQ = useGet<unknown>(`${B}/quality/rules?entity=${encodeURIComponent(entity)}`);
  const hist = useGet<unknown>(`${B}/validation/history?entity=${encodeURIComponent(entity)}`);
  const trend = useGet<unknown>(`${B}/validation/trend?entity=${encodeURIComponent(entity)}`);
  const run = useCall<Rec>();
  const act = useAction(() => {
    rulesQ.reload();
    hist.reload();
    trend.reload();
  });
  const [code, setCode] = useState("");
  const [field, setField] = useState("");
  const [kind, setKind] = useState("required");
  const [sev, setSev] = useState("medium");
  const [params, setParams] = useState<Record<string, string>[]>([]);
  const entities = rec(rec(cat.data).entities);
  const fields = asArr<string>(rec(entities[entity]), "fields").map(String);
  const kinds = asArr<string>(cat.data, "kinds").map(String);
  const rules = listIn(rulesQ.data);
  const problems: string[] = [];
  if (!/^[A-Za-z0-9_.-]{3,40}$/.test(code.trim()))
    problems.push("The code needs 3 to 40 letters, digits, dots, dashes or underscores.");
  if (!field && kind !== "unique") problems.push("Choose the field to check.");
  const body = useMemo(() => {
    const p: Record<string, unknown> = {};
    for (const r of params) {
      const k = (r.key ?? "").trim();
      if (!k) continue;
      const v = (r.value ?? "").trim();
      p[k] = /^-?\d+(\.\d+)?$/.test(v)
        ? Number(v)
        : kind === "one_of"
          ? v.split(",").map((x) => x.trim())
          : v;
    }
    return p;
  }, [params, kind]);
  const trendRows = listIn(trend.data);
  const histRows = listIn(hist.data);
  return (
    <div className="space-y-4">
      <Aside>
        A quality rule is a check the data must pass, such as “every student has an admission
        number”. Run the checks to see which records fail.
      </Aside>
      <Loaded q={cat}>
        {() => (
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label="Check"
              value={entity}
              onChange={setEntity}
              options={Object.keys(entities).map((e) => ({
                id: e,
                label: e[0].toUpperCase() + e.slice(1),
              }))}
            />
            <Go
              onClick={() =>
                run.call(`${B}/validation/run`, "POST", { entity }).then(() => {
                  hist.reload();
                  trend.reload();
                })
              }
              busy={run.busy}
            >
              Run the checks now
            </Go>
          </div>
        )}
      </Loaded>
      {run.err && <Banner tone="danger">{run.err}</Banner>}
      {run.data && (
        <Banner
          tone={num(run.data.failed ?? run.data.failures) ? "warn" : "ok"}
          title="Result of this run"
        >
          {num(run.data.checked ?? run.data.total)} records checked,{" "}
          {num(run.data.failed ?? run.data.failures)} problems found.
        </Banner>
      )}
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          <Block title="Rules">
            <Loaded q={rulesQ}>
              {() => (
                <ItemList
                  rows={rules}
                  empty="No rules for this yet."
                  title={(r) => pick(r, "code")}
                  status={(r) => (bool(r.enabled) ? "on" : "off")}
                  meta={(r) => [
                    { k: "Field", v: pick(r, "field") || "—" },
                    { k: "Rule", v: RULE_WORDS[pick(r, "kind")] ?? pick(r, "kind") },
                    { k: "Severity", v: pick(r, "severity") || "—" },
                  ]}
                  actions={(r) => (
                    <>
                      <Go
                        quiet
                        onClick={() =>
                          act.run(
                            `${B}/quality/rules/${encodeURIComponent(pick(r, "code"))}/toggle`,
                            "POST",
                            { enabled: !bool(r.enabled) },
                            bool(r.enabled) ? "Rule switched off." : "Rule switched on.",
                          )
                        }
                        busy={act.busy}
                      >
                        {bool(r.enabled) ? "Switch off" : "Switch on"}
                      </Go>
                      <TwoStep
                        label="Delete"
                        danger
                        sure="Yes, delete"
                        onYes={() =>
                          act.run(
                            `${B}/quality/rules/${encodeURIComponent(pick(r, "code"))}`,
                            "DELETE",
                            undefined,
                            "Rule deleted.",
                          )
                        }
                      />
                    </>
                  )}
                />
              )}
            </Loaded>
          </Block>
          <Block title="How the number of problems has changed">
            <Loaded q={trend}>
              {() =>
                trendRows.length === 0 ? (
                  <p className="text-sm text-ink/60">Run the checks a few times to see a trend.</p>
                ) : (
                  <ColumnChart
                    label="Problems found at each run"
                    items={trendRows
                      .slice(-12)
                      .map((t, i) => ({
                        label:
                          str(t.at ?? t.date ?? t.createdAt ?? i + 1).slice(5, 10) || String(i + 1),
                        value: num(t.failed ?? t.failures ?? t.problems ?? t.value),
                      }))}
                  />
                )
              }
            </Loaded>
          </Block>
          <Block title="Earlier runs">
            <DataTable
              caption="Earlier validation runs"
              rows={histRows}
              rowKey={(r, i) => idOf(r) || String(i)}
              pageSize={6}
              empty="No runs yet."
              columns={[
                {
                  key: "w",
                  head: "When",
                  cell: (r) => stampOf(r.createdAt ?? r.at),
                  sort: (r) => str(r.createdAt ?? r.at),
                },
                {
                  key: "c",
                  head: "Checked",
                  cell: (r) => num(r.checked ?? r.total),
                  align: "right",
                },
                {
                  key: "f",
                  head: "Problems",
                  cell: (r) => num(r.failed ?? r.failures),
                  align: "right",
                  sort: (r) => num(r.failed ?? r.failures),
                },
              ]}
            />
          </Block>
        </div>
        <FormCard
          title="Add a rule"
          submit="Save rule"
          busy={act.busy}
          disabled={problems.length > 0}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/quality/rules`,
                "POST",
                {
                  code: code.trim(),
                  entity,
                  ...(field ? { field } : {}),
                  kind,
                  severity: sev,
                  enabled: true,
                  ...(Object.keys(body).length ? { params: body } : {}),
                },
                "Rule saved.",
              )
            ) {
              setCode("");
              setParams([]);
            }
          }}
        >
          <Field
            label="Code"
            value={code}
            onChange={setCode}
            required
            max={40}
            hint="A short name, such as student.admission.required."
          />
          <Select
            label="Field"
            value={field}
            onChange={setField}
            none="Choose a field…"
            options={fields.map((f) => ({ id: f, label: f }))}
          />
          <Select
            label="The rule"
            value={kind}
            onChange={setKind}
            options={kinds.map((k) => ({ id: k, label: RULE_WORDS[k] ?? k }))}
          />
          <Select label="How serious" value={sev} onChange={setSev} options={SEV} />
          {["regex", "range", "max_length", "one_of"].includes(kind) && (
            <RowGrid
              label="Details"
              hint={
                kind === "range"
                  ? "Use min and max."
                  : kind === "regex"
                    ? "Use pattern."
                    : kind === "max_length"
                      ? "Use max."
                      : "Use values, separated by commas."
              }
              columns={[
                {
                  key: "key",
                  head: "Name",
                  placeholder:
                    kind === "range"
                      ? "min"
                      : kind === "regex"
                        ? "pattern"
                        : kind === "one_of"
                          ? "values"
                          : "max",
                },
                { key: "value", head: "Value" },
              ]}
              rows={params}
              onChange={setParams}
              blank={{ key: "", value: "" }}
              max={4}
              addLabel="Add a detail"
            />
          )}
          {problems.length > 0 && <Hint>{problems[0]}</Hint>}
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- lineage ---------- */
function LineagePanel() {
  const assets = useGet<unknown>(`${B}/assets`);
  const edges = useGet<unknown>(`${B}/lineage`);
  const trace = useCall<Rec>();
  const act = useAction(edges.reload);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [via, setVia] = useState("");
  const [how, setHow] = useState("");
  const [start, setStart] = useState("");
  const [dir, setDir] = useState<"down" | "up">("down");
  const opts = sortBy(listIn(assets.data), "name").map((a) => ({
    id: idOf(a),
    label: pick(a, "name"),
  }));
  const nameOf = (id: string) => opts.find((o) => o.id === id)?.label ?? id.slice(0, 8);
  const rows = listIn(edges.data);
  const steps = asArr<Rec>(trace.data, "steps", "edges", "path", "nodes");
  return (
    <div className="space-y-4">
      <Aside>
        Lineage shows where data comes from and where it goes. Each link says one asset feeds
        another, by what route and with what change on the way.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Block title="Links">
            <Loaded q={edges}>
              {() => (
                <ItemList
                  rows={rows}
                  empty="No links have been drawn."
                  title={(r) => `${nameOf(pick(r, "fromAsset"))} → ${nameOf(pick(r, "toAsset"))}`}
                  meta={(r) => [
                    { k: "Through", v: pick(r, "via") },
                    { k: "Change", v: pick(r, "transformation") },
                  ]}
                  actions={(r) => (
                    <TwoStep
                      label="Remove"
                      danger
                      sure="Yes, remove"
                      onYes={() =>
                        act.run(
                          `${B}/lineage/${encodeURIComponent(idOf(r))}`,
                          "DELETE",
                          undefined,
                          "Link removed.",
                        )
                      }
                    />
                  )}
                />
              )}
            </Loaded>
          </Block>
          <FormCard
            title="Trace the flow"
            submit="Trace"
            busy={trace.busy}
            err={trace.err}
            disabled={!start}
            onSubmit={() =>
              trace.call(`${B}/lineage/${encodeURIComponent(start)}/trace?direction=${dir}`)
            }
          >
            <Pick
              label="Start from"
              value={start}
              onChange={setStart}
              options={opts}
              none="Choose an asset…"
            />
            <Select
              label="Follow"
              value={dir}
              onChange={(v) => setDir(v as "down" | "up")}
              options={[
                { id: "down", label: "Where it goes (downstream)" },
                { id: "up", label: "Where it comes from (upstream)" },
              ]}
            />
            {trace.data && (
              <ol className="space-y-1 text-sm">
                {steps.length === 0 ? (
                  <li className="text-ink/60">
                    Nothing {dir === "down" ? "downstream" : "upstream"}.
                  </li>
                ) : (
                  steps.map((s, i) => (
                    <li key={i} className="border border-line bg-white p-2">
                      {pick(s, "name") ||
                        nameOf(pick(s, "id") || pick(s, "assetId")) ||
                        JSON.stringify(s)}
                      {pick(s, "depth") ? ` · step ${pick(s, "depth")}` : ""}
                    </li>
                  ))
                )}
              </ol>
            )}
          </FormCard>
        </div>
        <FormCard
          title="Draw a link"
          submit="Add link"
          busy={act.busy}
          disabled={!from || !to || from === to || via.trim().length < 3 || how.trim().length < 3}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/lineage`,
                "POST",
                { fromAsset: from, toAsset: to, via: via.trim(), transformation: how.trim() },
                "Link added.",
              )
            ) {
              setVia("");
              setHow("");
            }
          }}
        >
          <Pick
            label="Data comes from"
            value={from}
            onChange={setFrom}
            options={opts}
            none="Choose…"
          />
          <Pick label="and flows to" value={to} onChange={setTo} options={opts} none="Choose…" />
          <Field
            label="By what route"
            value={via}
            onChange={setVia}
            max={120}
            hint="For example nightly import, or API."
          />
          <Field
            label="What changes on the way"
            value={how}
            onChange={setHow}
            max={200}
            hint="For example names are removed."
          />
          {from && from === to && <Hint>An asset cannot feed itself.</Hint>}
        </FormCard>
      </div>
    </div>
  );
}

export default function GovAssets() {
  const [part, setPart] = useState("assets");
  const parts = [
    { id: "assets", label: "Data assets" },
    { id: "mine", label: "My responsibilities" },
    { id: "quality", label: "Quality rules" },
    { id: "lineage", label: "Where data flows" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Data assets">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "assets" && <AssetsPanel />}
      {part === "mine" && <MineePanel />}
      {part === "quality" && <QualityPanel />}
      {part === "lineage" && <LineagePanel />}
    </div>
  );
}
