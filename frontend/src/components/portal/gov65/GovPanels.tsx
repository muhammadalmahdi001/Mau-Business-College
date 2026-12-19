// A65 GOV — Data ownership, stewardship, sharing and reconciliation. Real routes (under /registry-gov38): GET /assets, GET /assets/:id/holders, POST /assets/:id/owner, POST /assets/:id/owner/transfer,
// POST /assets/:id/steward, GET /stewards/mine, POST /stewardships/:id/release, GET /dictionary, GET /sharing-approvals, POST /sharing-approvals, GET /reconciliation/history.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, Choose1, nice } from "../ui61";
import { Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { V5 } from "./govRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

export function OwnershipPanel() {
  const [n, setN] = useState(0);
  const assets = useGet<unknown>(V5.getAssets, [n]);
  const dir = useDirectory();
  const act = useAction(() => setN((x) => x + 1));
  const [domain, setDomain] = useState("");
  const [id, setId] = useState("");
  const [who, setWho] = useState("");
  const rows = rowsOf(assets.data, "items", "assets");
  const domains = [...new Set(rows.map((r) => str(r.domain)).filter(Boolean))];
  const shown = rows.filter((r) => !domain || str(r.domain) === domain);
  const sel = rows.find((r) => str(r.id) === id);
  const hold = useGet<unknown>(id ? V5.getAssetsHolders(id) : null, [id, n]);
  const nameOf = (uid: string) =>
    dir.people.find((p) => p.id === uid)?.label ?? (uid ? "Someone" : "Nobody");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        Every kind of personal data should have an owner who answers for it and a steward who looks
        after it day to day.
      </Banner>
      <Segmented
        name="gov-domain"
        value={domain}
        onChange={setDomain}
        options={[
          { id: "", label: "All areas" },
          ...domains.map((d) => ({ id: d, label: nice(d) })),
        ]}
      />
      <Loaded q={assets}>
        {() =>
          shown.length === 0 ? (
            <Empty>No data asset in this area.</Empty>
          ) : (
            <ul className="space-y-1">
              {shown.map((a) => (
                <li key={str(a.id)}>
                  <button
                    type="button"
                    aria-pressed={id === str(a.id)}
                    className={`flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded border p-2 text-left text-sm ${id === str(a.id) ? "border-forest bg-cream" : "border-line bg-white"}`}
                    onClick={() => setId(str(a.id))}
                  >
                    <span>
                      <span className="font-medium">{str(a.name)}</span>{" "}
                      <span className="text-xs text-ink/60">{nice(str(a.classification))}</span>
                    </span>
                    <span className="text-xs text-ink/70">
                      Owner: {nameOf(str(a.owner))} · Steward: {nameOf(str(a.steward))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {sel && (
        <Section title={`${str(sel.name)}`}>
          <p className="text-sm text-ink/70">{str(sel.description)}</p>
          <Loaded q={hold}>
            {() => {
              const h = rowsOf(hold.data, "items", "holders");
              return h.length === 0 ? (
                <p className="text-sm text-ink/60">No outside service provider holds this data.</p>
              ) : (
                <AutoTable
                  rows={h}
                  caption="Who holds this data"
                  skip={["id", "assetId", "processorId"]}
                />
              );
            }}
          </Loaded>
          <PersonPicker
            labelText="Person"
            value={who}
            onChange={setWho}
            people={dir.people}
            ok={dir.ok}
          />
          {!who && (
            <p className="text-xs text-ink/60">
              The buttons below are off until you choose a person.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Go
              busy={act.busy}
              disabled={!who || !!sel.owner}
              onClick={async () => {
                if (await act.run(V5.postAssetsOwner(id), "POST", { userId: who }, "Owner set."))
                  setWho("");
              }}
            >
              Make them the owner
            </Go>
            <TwoStep
              label="Hand ownership over to them"
              sure="Yes, transfer ownership"
              disabled={!who || !sel.owner}
              onYes={async () => {
                if (
                  await act.run(
                    V5.postAssetsOwnerTransfer(id),
                    "POST",
                    { userId: who },
                    "Ownership transferred.",
                  )
                )
                  setWho("");
              }}
            />
            <Go
              busy={act.busy}
              disabled={!who}
              onClick={async () => {
                if (
                  await act.run(V5.postAssetsSteward(id), "POST", { userId: who }, "Steward set.")
                )
                  setWho("");
              }}
            >
              Make them the steward
            </Go>
          </div>
          {!!sel.owner && (
            <p className="text-xs text-ink/60">
              This asset already has an owner, so use “Hand ownership over”.
            </p>
          )}
        </Section>
      )}
    </div>
  );
}

export function MyStewardshipsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(V5.getStewardsMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data, "items", "stewardships");
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You are not the steward of any data asset.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{str(r.assetName ?? rec(r.asset).name)}</span>
                    <span className="block text-xs text-ink/60">
                      Since {dayOnly(str(r.startedAt))}
                    </span>
                  </span>
                  <TwoStep
                    label="Step down"
                    sure="Yes, release me as steward"
                    danger
                    onYes={() =>
                      void act.run(
                        V5.postStewardshipsRelease(str(r.id)),
                        "POST",
                        {},
                        "You are no longer the steward.",
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function DictionaryPanel() {
  const [model, setModel] = useState("");
  const [term, setTerm] = useState("");
  const q = useGet<unknown>(
    `${V5.getDictionary}${model ? `?model=${encodeURIComponent(model)}` : ""}`,
    [model],
  );
  const rows = rowsOf(q.data, "items", "models", "fields");
  const models = [...new Set(rows.map((r) => str(r.model)).filter(Boolean))];
  const shown = rows.filter(
    (r) => !term.trim() || JSON.stringify(r).toLowerCase().includes(term.trim().toLowerCase()),
  );
  return (
    <div className="space-y-3">
      <Banner>
        The data dictionary explains every kind of data the system stores, and how sensitive it is.
      </Banner>
      <div className="grid gap-2 sm:grid-cols-2">
        <Choose1
          label="Record type"
          value={model}
          onChange={setModel}
          options={models.map((m) => ({ id: m, label: m }))}
          none="All record types"
        />
        <Field label="Search" value={term} onChange={setTerm} />
      </div>
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <Empty>Nothing matches.</Empty>
          ) : (
            <AutoTable rows={shown} caption="Data dictionary" max={60} />
          )
        }
      </Loaded>
    </div>
  );
}

const BASIS = [
  { id: "consent", label: "Consent" },
  { id: "contract", label: "Contract" },
  { id: "legal_obligation", label: "Legal duty" },
  { id: "legitimate_interest", label: "Legitimate interest" },
  { id: "public_task", label: "Public task" },
];
export function SharingPanel() {
  const [state, setState] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${V5.getSharingApprovals}${state ? `?status=${state}` : ""}`, [
    state,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({
    recipient: "",
    dataset: "",
    purpose: "",
    basis: "contract",
    ref: "",
  });
  const rows = rowsOf(q.data, "items", "approvals");
  const problem =
    f.recipient.trim().length < 3
      ? "Name the recipient."
      : f.dataset.trim().length < 3
        ? "Name the data to be shared."
        : f.purpose.trim().length < 15
          ? "Explain the purpose (15+ letters)."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="gov-share"
        value={state}
        onChange={setState}
        options={[
          { id: "", label: "All" },
          { id: "pending", label: "Waiting" },
          { id: "approved", label: "Approved" },
          { id: "rejected", label: "Rejected" },
          { id: "revoked", label: "Revoked" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No sharing request in this view.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="font-medium">{str(r.dataset)}</span> → {str(r.recipient)}
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <div className="text-xs text-ink/70">
                    {nice(str(r.basis))} · {str(r.purpose)}
                    {str(r.expiresAt) && ` · until ${dayOnly(str(r.expiresAt))}`}
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Ask to share data with someone outside"
        submit="Send the request"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              V5.postSharingApprovals,
              "POST",
              {
                recipient: f.recipient.trim(),
                dataset: f.dataset.trim(),
                purpose: f.purpose.trim(),
                basis: f.basis,
                agreementRef: f.ref.trim() || undefined,
              },
              "Request sent for approval.",
            )
          )
            setF({ recipient: "", dataset: "", purpose: "", basis: "contract", ref: "" });
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Field
          label="Who receives it"
          value={f.recipient}
          onChange={(v) => setF({ ...f, recipient: v })}
        />
        <Field label="What data" value={f.dataset} onChange={(v) => setF({ ...f, dataset: v })} />
        <Field label="Why" value={f.purpose} onChange={(v) => setF({ ...f, purpose: v })} area />
        <Choose1
          label="Legal basis"
          value={f.basis}
          onChange={(v) => setF({ ...f, basis: v })}
          options={BASIS}
          none="Choose…"
        />
        <Field
          label="Agreement reference (optional)"
          value={f.ref}
          onChange={(v) => setF({ ...f, ref: v })}
        />
      </FormCard>
    </div>
  );
}

export function ReconcileHistoryPanel() {
  const [kind, setKind] = useState("");
  const all = useGet<unknown>(V5.getReconciliationHistory);
  const kinds = [
    ...new Set(
      rowsOf(all.data, "items", "runs")
        .map((r) => str(r.kind))
        .filter(Boolean),
    ),
  ];
  const q = useGet<unknown>(
    `${V5.getReconciliationHistory}${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`,
    [kind],
  );
  const rows = rowsOf(q.data, "items", "runs");
  return (
    <div className="space-y-3">
      <Choose1
        label="Which comparison"
        value={kind}
        onChange={setKind}
        options={kinds.map((k) => ({ id: k, label: nice(k) }))}
        none="All"
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No reconciliation has been run.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                  <span className="font-medium">{nice(str(r.kind))}</span> ·{" "}
                  {stamp(str(r.createdAt ?? r.ranAt))} · {str(r.leftName)}: {str(r.leftCount)} vs{" "}
                  {str(r.rightName)}: {str(r.rightCount)} ·{" "}
                  {asArr(r.missingLeft).length + asArr(r.missingRight).length} differences
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
