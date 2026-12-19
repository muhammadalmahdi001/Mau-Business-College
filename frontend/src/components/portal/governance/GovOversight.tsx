// A60 GOV025-GOV034 — keeping watch: which outside processors hold which data (and what has no processor on record), reconciliation checks between systems, the data dictionary with documentation coverage,
// handing over a leaver's data responsibilities, and the governance audit trail with a tamper check.
// Real routes (under /registry-gov38): GET /processor-map, GET /processor-gaps, POST /processor-links, POST /processor-links/remove, GET /reconciliation/latest|history, POST /reconciliation/run,
// GET /dictionary?model=, GET /dictionary/coverage, POST /ownership-transfer/preview, POST|GET /ownership-transfer, GET /audit-trail, GET /audit-trail/summary?days=, GET /audit-trail/integrity.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Pick } from "../ui52";
import { Banner, DataTable, Hint, asArr, bool, num, rec, saveCsv, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, Tally, idOf, pick, stampOf } from "../ui59";
import {
  Aside,
  Block,
  FormCard,
  Select,
  State,
  TickGroup,
  listIn,
  plainFacts,
  sortBy,
} from "../ui60";

const B = "/registry-gov38";
const SENS_TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  credential: "danger",
  sensitive_personal: "danger",
  financial: "warn",
  personal: "warn",
  academic: "neutral",
  operational: "ok",
};

/* ---------- processors ---------- */
function Processors() {
  const map = useGet<unknown>(`${B}/processor-map`);
  const gaps = useGet<unknown>(`${B}/processor-gaps`);
  const assets = useGet<unknown>(`${B}/assets`);
  const act = useAction(() => {
    map.reload();
    gaps.reload();
  });
  const [pid, setPid] = useState("");
  const [asset, setAsset] = useState("");
  const [note, setNote] = useState("");
  const rows = listIn(map.data);
  const gapRows = listIn(gaps.data);
  const opts = sortBy(listIn(assets.data), "name").map((a) => ({
    id: idOf(a),
    label: pick(a, "name"),
  }));
  const assetName = (x: unknown) =>
    typeof x === "string"
      ? (opts.find((o) => o.id === x)?.label ?? x)
      : pick(rec(x), "name") || opts.find((o) => o.id === idOf(rec(x)))?.label || "Asset";
  return (
    <div className="space-y-4">
      <Aside>
        An outside processor is a company that handles college data for it, such as a payment or
        e-mail provider. Each one should be linked to the data assets it touches so that nothing is
        hidden.
      </Aside>
      <Loaded q={gaps}>
        {() => (
          <FigureRow>
            <Figure label="Processors on record" value={rows.length} />
            <Figure label="Gaps" value={gapRows.length} tone={gapRows.length ? "warn" : "ok"} />
          </FigureRow>
        )}
      </Loaded>
      {gapRows.length > 0 && (
        <Banner tone="warn" title="Gaps to close">
          <ul className="list-disc pl-5">
            {gapRows.slice(0, 8).map((g, i) => (
              <li key={i}>
                {pick(g, "message") ||
                  pick(g, "name") ||
                  pick(g, "processor") ||
                  plainFacts(g)
                    .map((f) => `${f.k}: ${f.v}`)
                    .join(", ")}
              </li>
            ))}
          </ul>
        </Banner>
      )}
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Loaded q={map}>
          {() => (
            <ItemList
              rows={rows}
              empty="No processors are linked to data yet."
              title={(r) => pick(r, "name", "processor") || pick(r, "processorId")}
              meta={(r) => [{ k: "Data held", v: asArr(r, "assets").length }]}
              body={(r) => (
                <ul className="space-y-1">
                  {asArr<unknown>(r, "assets").map((a, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between gap-2 border border-line bg-white p-2 text-sm"
                    >
                      <span>{assetName(a)}</span>
                      <TwoStep
                        label="Unlink"
                        danger
                        sure="Yes, unlink"
                        onYes={() =>
                          act.run(
                            `${B}/processor-links/remove`,
                            "POST",
                            {
                              processorId: pick(r, "processorId") || idOf(r),
                              assetId: typeof a === "string" ? a : idOf(rec(a)),
                            },
                            "Link removed.",
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            />
          )}
        </Loaded>
        <FormCard
          title="Link a processor to data"
          submit="Save link"
          busy={act.busy}
          disabled={!pid.trim() || !asset}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/processor-links`,
                "POST",
                {
                  processorId: pid.trim(),
                  assetId: asset,
                  ...(note.trim() ? { note: note.trim() } : {}),
                },
                "Linked.",
              )
            ) {
              setAsset("");
              setNote("");
            }
          }}
        >
          <Field
            label="Processor"
            value={pid}
            onChange={setPid}
            required
            max={120}
            hint="The processor's number from the vendor register."
          />
          <Pick
            label="Data it handles"
            value={asset}
            onChange={setAsset}
            options={opts}
            none="Choose an asset…"
          />
          <Field label="Note" value={note} onChange={setNote} max={200} />
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- reconciliation ---------- */
function Reconciliation() {
  const latest = useGet<unknown>(`${B}/reconciliation/latest`);
  const [kind, setKind] = useState("");
  const hist = useGet<unknown>(
    `${B}/reconciliation/history${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`,
  );
  const run = useCall<Rec>();
  const rows = listIn(latest.data);
  const h = listIn(hist.data);
  const doRun = async (k: string) => {
    await run.call(`${B}/reconciliation/run`, "POST", { kind: k });
    latest.reload();
    hist.reload();
  };
  return (
    <div className="space-y-4">
      <Aside>
        A reconciliation compares two lists that should match, such as users and people records, and
        shows what is on one side only.
      </Aside>
      <Loaded q={latest}>
        {() => (
          <ul className="grid gap-2 sm:grid-cols-2">
            {rows.map((r) => (
              <li key={pick(r, "kind")} className="border border-line bg-white p-3">
                <p className="font-medium">{pick(r, "kind").replace(/[_-]+/g, " ")}</p>
                <p className="mt-1 text-sm">
                  <State
                    tone={
                      pick(r, "status") === "ok" || pick(r, "status") === "matched"
                        ? "ok"
                        : pick(r, "status") === "never run"
                          ? "neutral"
                          : "warn"
                    }
                  >
                    {pick(r, "status")}
                  </State>
                </p>
                <p className="text-xs text-ink/60">{r.at ? stampOf(r.at) : "Never run"}</p>
                <div className="mt-2 flex gap-2">
                  <Go onClick={() => doRun(pick(r, "kind"))} busy={run.busy}>
                    Run now
                  </Go>
                  <Go
                    quiet
                    onClick={() => setKind(kind === pick(r, "kind") ? "" : pick(r, "kind"))}
                  >
                    {kind === pick(r, "kind") ? "All history" : "Its history"}
                  </Go>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {run.err && <Banner tone="danger">{run.err}</Banner>}
      {run.data && (
        <Banner
          tone={
            pick(run.data, "status") === "ok" || pick(run.data, "status") === "matched"
              ? "ok"
              : "warn"
          }
          title="Result of the run"
        >
          {plainFacts(run.data)
            .map((f) => `${f.k}: ${f.v}`)
            .join(" · ")}
        </Banner>
      )}
      <Block title={kind ? `History: ${kind.replace(/[_-]+/g, " ")}` : "History"}>
        <Loaded q={hist}>
          {() => (
            <DataTable
              caption="Reconciliation history"
              rows={h}
              rowKey={(r, i) => idOf(r) || String(i)}
              pageSize={8}
              empty="Nothing has been run."
              columns={[
                {
                  key: "w",
                  head: "When",
                  cell: (r) => stampOf(r.createdAt ?? r.at),
                  sort: (r) => str(r.createdAt ?? r.at),
                },
                { key: "k", head: "Check", cell: (r) => pick(r, "kind").replace(/[_-]+/g, " ") },
                {
                  key: "s",
                  head: "Result",
                  cell: (r) => (
                    <State
                      tone={
                        pick(r, "status") === "ok" || pick(r, "status") === "matched"
                          ? "ok"
                          : "warn"
                      }
                    >
                      {pick(r, "status")}
                    </State>
                  ),
                },
                {
                  key: "o",
                  head: "Only in the first",
                  cell: (r) => num(r.onlyLeft ?? asArr(r, "onlyLeft").length),
                  align: "right",
                },
                {
                  key: "p",
                  head: "Only in the second",
                  cell: (r) => num(r.onlyRight ?? asArr(r, "onlyRight").length),
                  align: "right",
                },
              ]}
            />
          )}
        </Loaded>
      </Block>
    </div>
  );
}

/* ---------- dictionary ---------- */
function Dictionary() {
  const cov = useGet<Rec>(`${B}/dictionary/coverage`);
  const [model, setModel] = useState("");
  const [find, setFind] = useState("");
  const dict = useGet<unknown>(
    `${B}/dictionary${model ? `?model=${encodeURIComponent(model)}` : ""}`,
  );
  const [onlySens, setOnlySens] = useState(false);
  const models = listIn(dict.data);
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return models.filter(
      (m) =>
        !f ||
        pick(m, "model").toLowerCase().includes(f) ||
        asArr<Rec>(m, "fields").some((x) => pick(x, "field").toLowerCase().includes(f)),
    );
  }, [models, find]);
  const c = cov.data ?? {};
  const pct = num(c.documentedPercent ?? c.coveragePercent);
  return (
    <div className="space-y-4">
      <Loaded q={cov}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Models" value={num(c.models)} />
              <Figure label="Fields" value={num(c.fields)} />
              <Figure
                label="Documented"
                value={`${pct}%`}
                tone={pct >= 80 ? "ok" : pct >= 50 ? "warn" : "danger"}
              />
              <Figure
                label="Sensitive and undocumented"
                value={num(c.sensitiveUndocumented)}
                tone={num(c.sensitiveUndocumented) ? "danger" : "ok"}
              />
            </FigureRow>
            <Meter
              value={pct}
              max={100}
              label={`${pct} percent of fields are documented`}
              tone={pct >= 80 ? "ok" : "warn"}
            />
          </>
        )}
      </Loaded>
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label="Find a model or field"
          value={find}
          onChange={setFind}
          placeholder="student, email…"
        />
        <Select
          label="Show"
          value={model}
          onChange={setModel}
          none="All models"
          options={models.map((m) => ({ id: pick(m, "model"), label: pick(m, "model") }))}
        />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={onlySens}
            onChange={(e) => setOnlySens(e.target.checked)}
          />{" "}
          Sensitive fields only
        </label>
      </div>
      <Loaded q={dict}>
        {() => (
          <ul className="space-y-2">
            {shown.slice(0, 40).map((m) => {
              const fields = asArr<Rec>(m, "fields").filter(
                (f) =>
                  !onlySens ||
                  ["credential", "sensitive_personal"].includes(pick(f, "sensitivity")),
              );
              if (!fields.length) return null;
              return (
                <li key={pick(m, "model")} className="border border-line bg-white">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="font-medium">{pick(m, "model")}</span>
                      <span className="text-xs text-ink/60">
                        {fields.length} fields · {fields.filter((f) => bool(f.documented)).length}{" "}
                        documented
                      </span>
                    </summary>
                    <div className="overflow-x-auto border-t border-line p-2">
                      <table className="w-full min-w-[34rem] text-sm">
                        <thead>
                          <tr className="text-left text-xs uppercase tracking-wide text-ink/55">
                            <th className="py-1 font-normal">Field</th>
                            <th className="font-normal">Type</th>
                            <th className="font-normal">Sensitivity</th>
                            <th className="font-normal">What it is for</th>
                          </tr>
                        </thead>
                        <tbody>
                          {fields.map((f) => (
                            <tr key={pick(f, "field")} className="border-t border-line align-top">
                              <td className="py-1 font-medium">
                                {pick(f, "field")}
                                {bool(f.required) ? " *" : ""}
                                {bool(f.key) ? " (key)" : ""}
                              </td>
                              <td>{pick(f, "type")}</td>
                              <td>
                                <State tone={SENS_TONE[pick(f, "sensitivity")] ?? "neutral"}>
                                  {pick(f, "sensitivity").replace(/_/g, " ")}
                                </State>
                              </td>
                              <td className="text-ink/70">
                                {pick(f, "purpose") || (
                                  <span className="text-gold-dark">Not documented</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
      {shown.length > 40 && (
        <Hint>Showing the first 40 models. Narrow the search to see others.</Hint>
      )}
    </div>
  );
}

/* ---------- ownership transfer ---------- */
const CLASSES = [
  { id: "data_ownership", label: "Data assets they own", note: "Moves to the new owner." },
  {
    id: "requirement_ownership",
    label: "Compliance requirements they own",
    note: "Moves to the new owner.",
  },
];
function Transfer() {
  const dir = useDirectory();
  const hist = useGet<unknown>(`${B}/ownership-transfer`);
  const prev = useCall<Rec>();
  const act = useAction(hist.reload);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [classes, setClasses] = useState<string[]>(["data_ownership", "requirement_ownership"]);
  const [reason, setReason] = useState("");
  const rows = listIn(hist.data);
  const nameOf = (id: string) =>
    dir.people.find((p) => p.id === id)?.label.split(" · ")[0] ?? id.slice(0, 8);
  return (
    <div className="space-y-4">
      <Aside title="When someone leaves or changes role">
        Hand their data responsibilities to a successor so nothing is left without an owner. You
        cannot transfer your own, and nothing moves while a person&apos;s records are under legal
        hold.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <FormCard
          title="Hand over"
          submit="Transfer responsibilities"
          busy={act.busy}
          disabled={!from || !to || from === to || !classes.length || reason.trim().length < 5}
          msg={act.msg}
          err={act.err}
          danger
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/ownership-transfer`,
                "POST",
                { fromUserId: from, toUserId: to, classes, reason: reason.trim() },
                "Responsibilities transferred.",
              )
            ) {
              setReason("");
            }
          }}
        >
          <PersonPicker
            labelText="From (leaving)"
            value={from}
            onChange={setFrom}
            people={dir.people}
            ok={dir.ok}
          />
          <Go
            quiet
            busy={prev.busy}
            disabled={!from}
            onClick={() =>
              prev.call(`${B}/ownership-transfer/preview`, "POST", { fromUserId: from })
            }
          >
            See what they hold
          </Go>
          {prev.err && <Banner tone="danger">{prev.err}</Banner>}
          {prev.data && (
            <Tally
              items={[
                { k: "Data assets", v: num(prev.data.data_ownership) },
                { k: "Requirements", v: num(prev.data.requirement_ownership) },
              ]}
            />
          )}
          <PersonPicker
            labelText="To (successor)"
            value={to}
            onChange={setTo}
            people={dir.people}
            ok={dir.ok}
          />
          <TickGroup
            legend="What to hand over"
            options={CLASSES}
            value={classes}
            onChange={setClasses}
            columns={1}
          />
          <Field
            label="Why"
            value={reason}
            onChange={setReason}
            max={200}
            required
            hint="For example: left the college on 30 June."
          />
          {from && from === to && <Hint>Choose a different successor.</Hint>}
        </FormCard>
        <Block title="Earlier transfers">
          <Loaded q={hist}>
            {() => (
              <ItemList
                rows={rows}
                empty="No transfers yet."
                title={(r) => `${nameOf(pick(r, "fromUserId"))} → ${nameOf(pick(r, "toUserId"))}`}
                meta={(r) => [
                  { k: "When", v: stampOf(r.createdAt ?? r.at) },
                  { k: "Reason", v: pick(r, "reason") },
                  {
                    k: "Moved",
                    v:
                      Object.entries(rec(r.moved))
                        .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`)
                        .join(", ") || "—",
                  },
                ]}
              />
            )}
          </Loaded>
        </Block>
      </div>
    </div>
  );
}

/* ---------- audit trail ---------- */
function Trail() {
  const [action, setAction] = useState("");
  const [days, setDays] = useState("30");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const dir = useDirectory();
  const q = useGet<unknown>(
    `${B}/audit-trail?${[action ? `action=${encodeURIComponent(action)}` : "", from ? `from=${from}` : "", to ? `to=${to}T23:59:59` : ""].filter(Boolean).join("&")}`,
  );
  const sum = useGet<Rec>(`${B}/audit-trail/summary?days=${days}`);
  const integrity = useCall<Rec>();
  const rows = listIn(q.data);
  const byAction = Object.entries(rec(sum.data?.byAction))
    .map(([a, n]) => ({ a, n: num(n) }))
    .sort((x, y) => y.n - x.n);
  const nameOf = (id: string) =>
    id ? (dir.people.find((p) => p.id === id)?.label.split(" · ")[0] ?? id.slice(0, 8)) : "system";
  return (
    <div className="space-y-4">
      <Loaded q={sum}>
        {() => (
          <FigureRow>
            <Figure
              label={`Events, last ${days} days`}
              value={num(sum.data?.events ?? sum.data?.total)}
            />
            <Figure label="Kinds of action" value={byAction.length} />
            <Figure
              label="Most common"
              value={byAction[0] ? byAction[0].a.replace(/_/g, " ").toLowerCase() : "—"}
            />
          </FigureRow>
        )}
      </Loaded>
      <Panel
        title="Has anyone tampered with the trail?"
        note="Every entry is chained to the one before it. This checks the chain."
      >
        <Go onClick={() => integrity.call(`${B}/audit-trail/integrity`)} busy={integrity.busy}>
          Check the chain
        </Go>
        {integrity.err && <Banner tone="danger">{integrity.err}</Banner>}
        {integrity.data && (
          <Banner
            tone={
              bool(integrity.data.ok ?? integrity.data.intact ?? integrity.data.valid)
                ? "ok"
                : "danger"
            }
            title={
              bool(integrity.data.ok ?? integrity.data.intact ?? integrity.data.valid)
                ? "The trail is intact"
                : "The chain is broken"
            }
          >
            {plainFacts(integrity.data)
              .map((f) => `${f.k}: ${f.v}`)
              .join(" · ")}
          </Banner>
        )}
      </Panel>
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="What kind"
          value={action}
          onChange={setAction}
          none="All governance actions"
          options={[
            "DATA_ASSET",
            "DATA_OWNER",
            "DATA_STEWARD",
            "DATA_QUALITY",
            "DATA_LINEAGE",
            "ARCHIVAL",
            "RECORD_HOLD",
            "DISPOSAL",
            "EXPORT_",
            "SHARING_APPROVAL",
            "OWNERSHIP_TRANSFER",
            "PRIVACY_",
            "DELETION_",
            "CONSENT_WITHDRAWN",
            "RETENTION_",
          ].map((a) => ({
            id: a,
            label: a
              .replace(/_$/, "")
              .replace(/_/g, " ")
              .toLowerCase()
              .replace(/^./, (c) => c.toUpperCase()),
          }))}
        />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
        <Select
          label="Summary"
          value={days}
          onChange={setDays}
          options={[
            { id: "7", label: "7 days" },
            { id: "30", label: "30 days" },
            { id: "90", label: "90 days" },
          ]}
        />
        <Go
          quiet
          disabled={!rows.length}
          onClick={() =>
            saveCsv(
              "governance-audit-trail.csv",
              ["When", "By", "Action", "About", "Detail"],
              rows.map((r) => [
                str(r.at),
                nameOf(pick(r, "by")),
                pick(r, "action"),
                pick(r, "entity"),
                JSON.stringify(r.detail ?? {}),
              ]),
            )
          }
        >
          Download
        </Go>
      </div>
      <Loaded q={q}>
        {() => (
          <DataTable
            caption="Governance audit trail"
            rows={rows}
            rowKey={(r, i) => `${str(r.at)}-${i}`}
            pageSize={12}
            empty="No events match."
            columns={[
              { key: "w", head: "When", cell: (r) => stampOf(r.at), sort: (r) => str(r.at) },
              {
                key: "b",
                head: "By",
                cell: (r) => nameOf(pick(r, "by")),
                sort: (r) => pick(r, "by"),
              },
              {
                key: "a",
                head: "What",
                cell: (r) =>
                  pick(r, "action")
                    .replace(/_/g, " ")
                    .toLowerCase()
                    .replace(/^./, (c) => c.toUpperCase()),
                sort: (r) => pick(r, "action"),
              },
              {
                key: "e",
                head: "About",
                cell: (r) => <span className="text-xs text-ink/70">{pick(r, "entity")}</span>,
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}

export default function GovOversight() {
  const [part, setPart] = useState("proc");
  const parts = [
    { id: "proc", label: "Outside processors" },
    { id: "rec", label: "Reconciliation" },
    { id: "dict", label: "Data dictionary" },
    { id: "xfer", label: "Hand over responsibilities" },
    { id: "trail", label: "Audit trail" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Oversight">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "proc" && <Processors />}
      {part === "rec" && <Reconciliation />}
      {part === "dict" && <Dictionary />}
      {part === "xfer" && <Transfer />}
      {part === "trail" && <Trail />}
    </div>
  );
}
