// A60 GOV013-GOV024 — the life of records: archive records for a set number of years, legal holds that stop deletion, secure disposal with a certificate, approval of data exports, and approval of sharing data with outside parties.
// Real routes (under /registry-gov38): GET|POST /archival, POST /archival/:id/decide|run, GET|POST /holds, GET /holds/record, POST /holds/:id/release, GET /disposal/due, GET|POST /disposal, POST /disposal/:id/execute|cancel,
// GET|POST /exports, GET /exports/queue, POST /exports/:id/decide|run, GET|POST /sharing-approvals, GET /sharing-approvals/expiring, POST /sharing-approvals/:id/decide|revoke.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, NumberField, asArr, num } from "../ui57";
import { Go, ItemList, NoteBox, daysUntil, idOf, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, LineList, Select, listIn } from "../ui60";

const B = "/registry-gov38";
const BASES = [
  { id: "consent", label: "The person agreed" },
  { id: "contract", label: "A contract requires it (quote the agreement)" },
  { id: "legal_obligation", label: "The law requires it" },
  { id: "regulator_request", label: "A regulator asked for it" },
  { id: "court_order", label: "A court ordered it" },
];
const METHODS = [
  { id: "crypto_shred", label: "Destroy the encryption keys (crypto-shred)" },
  { id: "secure_delete", label: "Overwrite and delete (secure delete)" },
];
const classWord = (c: string) => c.replace(/[_-]+/g, " ").replace(/^./, (x) => x.toUpperCase());

/* ---------- archival ---------- */
function Archival() {
  const q = useGet<unknown>(`${B}/archival`);
  const act = useAction(q.reload);
  const [cls, setCls] = useState("");
  const [ids, setIds] = useState<string[]>([""]);
  const [years, setYears] = useState("7");
  const rows = listIn(q.data);
  const idList = ids.map((x) => x.trim()).filter(Boolean);
  const pending = rows.filter(
    (r) => pick(r, "status") === "requested" || pick(r, "status") === "pending",
  ).length;
  return (
    <div className="space-y-4">
      <Aside>
        Archiving moves old records out of daily use and keeps them for the years you set. Someone
        other than the requester approves it, then it is run.
      </Aside>
      <FigureRow>
        <Figure label="Requests" value={rows.length} />
        <Figure label="Waiting for a decision" value={pending} tone={pending ? "warn" : "ok"} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No archival requests."
              title={(r) =>
                `${classWord(pick(r, "recordClass"))} · ${num(r.count ?? asArr(r, "ids").length)} records`
              }
              status={(r) => pick(r, "status")}
              meta={(r) => [
                { k: "Keep for", v: `${num(r.retainYears)} years` },
                { k: "Asked", v: stampOf(r.createdAt) },
                { k: "Decided", v: r.decidedAt ? stampOf(r.decidedAt) : "Not yet" },
              ]}
              actions={(r) => {
                const st = pick(r, "status");
                return (
                  <>
                    {(st === "requested" || st === "pending") && (
                      <>
                        <Go
                          onClick={() =>
                            act.run(
                              `${B}/archival/${encodeURIComponent(idOf(r))}/decide`,
                              "POST",
                              { approve: true },
                              "Approved.",
                            )
                          }
                          busy={act.busy}
                        >
                          Approve
                        </Go>
                        <TwoStep
                          label="Reject"
                          danger
                          sure="Yes, reject"
                          onYes={() =>
                            act.run(
                              `${B}/archival/${encodeURIComponent(idOf(r))}/decide`,
                              "POST",
                              { approve: false },
                              "Rejected.",
                            )
                          }
                        />
                      </>
                    )}
                    {st === "approved" && (
                      <TwoStep
                        label="Run the archive"
                        sure="Yes, archive now"
                        onYes={() =>
                          act.run(
                            `${B}/archival/${encodeURIComponent(idOf(r))}/run`,
                            "POST",
                            undefined,
                            "Records archived.",
                          )
                        }
                      />
                    )}
                  </>
                );
              }}
            />
          )}
        </Loaded>
        <FormCard
          title="Ask to archive records"
          submit="Send for approval"
          busy={act.busy}
          disabled={!cls.trim() || !idList.length || !(Number(years) >= 1 && Number(years) <= 99)}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/archival`,
                "POST",
                { recordClass: cls.trim(), ids: idList, retainYears: Number(years) },
                "Sent for approval.",
              )
            ) {
              setIds([""]);
              setCls("");
            }
          }}
        >
          <Field
            label="Kind of record"
            value={cls}
            onChange={setCls}
            required
            max={60}
            hint="For example student_record or fee_statement."
          />
          <LineList
            label="Record numbers"
            items={ids}
            onChange={setIds}
            max={200}
            addLabel="Add a record number"
            placeholder="Record id"
          />
          <NumberField
            label="Keep for"
            value={years}
            onChange={setYears}
            min={1}
            max={99}
            suffix="years"
          />
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- holds ---------- */
function Holds() {
  const q = useGet<unknown>(`${B}/holds`);
  const act = useAction(q.reload);
  const look = useCall<unknown>();
  const [cls, setCls] = useState("");
  const [rid, setRid] = useState("");
  const [ref, setRef] = useState("");
  const [why, setWhy] = useState("");
  const [lc, setLc] = useState("");
  const [lr, setLr] = useState("");
  const [open, setOpen] = useState("");
  const rows = listIn(q.data);
  const found = listIn(look.data);
  return (
    <div className="space-y-4">
      <Aside>
        A legal hold stops a record being archived, changed or destroyed, usually because of a
        dispute or investigation. A held record stays until the hold is released with a note.
      </Aside>
      <FigureRow>
        <Figure label="Active holds" value={rows.length} tone={rows.length ? "warn" : "ok"} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No record is on hold."
              title={(r) => `${classWord(pick(r, "recordClass"))} · ${pick(r, "recordId")}`}
              meta={(r) => [
                { k: "Reference", v: pick(r, "reference") },
                { k: "Placed", v: stampOf(r.createdAt) },
              ]}
              body={(r) => (
                <div className="space-y-2">
                  <p className="text-sm">{pick(r, "reason")}</p>
                  {open === idOf(r) && (
                    <NoteBox
                      labelText="Why can this hold be released?"
                      submit="Release the hold"
                      min={5}
                      busy={act.busy}
                      onSubmit={async (note) => {
                        if (
                          await act.run(
                            `${B}/holds/${encodeURIComponent(idOf(r))}/release`,
                            "POST",
                            { note },
                            "Hold released.",
                          )
                        )
                          setOpen("");
                      }}
                    />
                  )}
                </div>
              )}
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                  {open === idOf(r) ? "Cancel" : "Release"}
                </Go>
              )}
            />
          )}
        </Loaded>
        <div className="space-y-4">
          <FormCard
            title="Place a hold"
            submit="Place hold"
            busy={act.busy}
            disabled={!cls.trim() || !rid.trim() || ref.trim().length < 3 || why.trim().length < 10}
            msg={act.msg}
            err={act.err}
            onSubmit={async () => {
              if (
                await act.run(
                  `${B}/holds`,
                  "POST",
                  {
                    recordClass: cls.trim(),
                    recordId: rid.trim(),
                    reference: ref.trim(),
                    reason: why.trim(),
                  },
                  "Hold placed.",
                )
              ) {
                setRid("");
                setRef("");
                setWhy("");
              }
            }}
          >
            <Field label="Kind of record" value={cls} onChange={setCls} required max={60} />
            <Field label="Record number" value={rid} onChange={setRid} required max={80} />
            <Field
              label="Case or reference"
              value={ref}
              onChange={setRef}
              required
              max={80}
              hint="The case number or letter this hold is for."
            />
            <Field
              label="Why"
              value={why}
              onChange={setWhy}
              area
              rows={3}
              max={500}
              required
              hint="At least 10 characters."
            />
          </FormCard>
          <FormCard
            title="Is this record on hold?"
            submit="Check"
            busy={look.busy}
            err={look.err}
            disabled={!lc.trim() || !lr.trim()}
            onSubmit={() =>
              look.call(
                `${B}/holds/record?recordClass=${encodeURIComponent(lc.trim())}&recordId=${encodeURIComponent(lr.trim())}`,
              )
            }
          >
            <Field label="Kind of record" value={lc} onChange={setLc} />
            <Field label="Record number" value={lr} onChange={setLr} />
            {look.data !== null &&
              (found.length ? (
                <Banner tone="warn" title="Yes, it is on hold">
                  {found.map((f) => pick(f, "reference")).join(", ")}
                </Banner>
              ) : (
                <Banner tone="ok">No, it is not on hold.</Banner>
              ))}
          </FormCard>
        </div>
      </div>
    </div>
  );
}

/* ---------- disposal ---------- */
function Disposal() {
  const due = useGet<unknown>(`${B}/disposal/due`);
  const certs = useGet<unknown>(`${B}/disposal`);
  const act = useAction(() => {
    due.reload();
    certs.reload();
  });
  const [method, setMethod] = useState("crypto_shred");
  const dueRows = listIn(due.data);
  const rows = listIn(certs.data);
  return (
    <div className="space-y-4">
      <Aside title="Destroying data is permanent">
        Only records past their retention date and not on hold are included. A certificate is kept
        as proof. Ask first, then a second step runs the destruction.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block title="Records past their keep-until date">
          <Loaded q={due}>
            {() => (
              <>
                <Select
                  label="How to destroy"
                  value={method}
                  onChange={setMethod}
                  options={METHODS}
                />
                <ItemList
                  rows={dueRows}
                  empty="Nothing is due for disposal."
                  title={(r) => classWord(pick(r, "recordClass"))}
                  meta={(r) => [{ k: "Records", v: num(r.count ?? r.records) }]}
                  actions={(r) => (
                    <Go
                      onClick={() =>
                        act.run(
                          `${B}/disposal`,
                          "POST",
                          { recordClass: pick(r, "recordClass"), method },
                          "Disposal requested.",
                        )
                      }
                      busy={act.busy}
                    >
                      Request disposal
                    </Go>
                  )}
                />
              </>
            )}
          </Loaded>
        </Block>
        <Block title="Certificates">
          <Loaded q={certs}>
            {() => (
              <ItemList
                rows={rows}
                empty="No disposal has been requested."
                title={(r) =>
                  `${classWord(pick(r, "recordClass"))} · ${num(r.recordCount ?? r.count)} records`
                }
                status={(r) => pick(r, "status")}
                meta={(r) => [
                  {
                    k: "Method",
                    v:
                      METHODS.find((m) => m.id === pick(r, "method"))?.id.replace("_", " ") ??
                      pick(r, "method"),
                  },
                  { k: "Asked", v: stampOf(r.createdAt) },
                  { k: "Done", v: r.executedAt ? stampOf(r.executedAt) : "Not yet" },
                ]}
                actions={(r) =>
                  pick(r, "status") === "requested" ? (
                    <>
                      <TwoStep
                        label="Destroy now"
                        danger
                        sure="Yes, destroy for good"
                        onYes={() =>
                          act.run(
                            `${B}/disposal/${encodeURIComponent(idOf(r))}/execute`,
                            "POST",
                            undefined,
                            "Records destroyed. The certificate is saved.",
                          )
                        }
                      />
                      <Go
                        quiet
                        onClick={() =>
                          act.run(
                            `${B}/disposal/${encodeURIComponent(idOf(r))}/cancel`,
                            "POST",
                            undefined,
                            "Request cancelled.",
                          )
                        }
                        busy={act.busy}
                      >
                        Cancel
                      </Go>
                    </>
                  ) : null
                }
              />
            )}
          </Loaded>
        </Block>
      </div>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

/* ---------- exports ---------- */
function Exports() {
  const mine = useGet<unknown>(`${B}/exports`);
  const queue = useGet<unknown>(`${B}/exports/queue`);
  const act = useAction(() => {
    mine.reload();
    queue.reload();
  });
  const [dataset, setDataset] = useState("");
  const [purpose, setPurpose] = useState("");
  const [fields, setFields] = useState<string[]>([]);
  const q = listIn(queue.data);
  const rows = listIn(mine.data);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Waiting for approval" value={q.length} tone={q.length ? "warn" : "ok"} />
        <Figure label="My requests" value={rows.length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          <Block title="To decide" hint="Requests from others. You cannot approve your own.">
            <Loaded q={queue}>
              {() => (
                <ItemList
                  rows={q}
                  empty="Nothing is waiting."
                  title={(r) => pick(r, "dataset")}
                  meta={(r) => [
                    { k: "Purpose", v: pick(r, "purpose") },
                    { k: "Fields", v: asArr<string>(r, "fields").join(", ") || "All" },
                    { k: "Asked", v: stampOf(r.createdAt) },
                  ]}
                  actions={(r) => (
                    <>
                      <Go
                        onClick={() =>
                          act.run(
                            `${B}/exports/${encodeURIComponent(idOf(r))}/decide`,
                            "POST",
                            { approve: true },
                            "Approved.",
                          )
                        }
                        busy={act.busy}
                      >
                        Approve
                      </Go>
                      <TwoStep
                        label="Reject"
                        danger
                        sure="Yes, reject"
                        onYes={() =>
                          act.run(
                            `${B}/exports/${encodeURIComponent(idOf(r))}/decide`,
                            "POST",
                            { approve: false },
                            "Rejected.",
                          )
                        }
                      />
                    </>
                  )}
                />
              )}
            </Loaded>
          </Block>
          <Block title="My requests">
            <Loaded q={mine}>
              {() => (
                <ItemList
                  rows={rows}
                  empty="You have not asked for an export."
                  title={(r) => pick(r, "dataset")}
                  status={(r) => pick(r, "status")}
                  meta={(r) => [
                    { k: "Purpose", v: pick(r, "purpose") },
                    { k: "Asked", v: stampOf(r.createdAt) },
                  ]}
                  actions={(r) =>
                    pick(r, "status") === "approved" ? (
                      <Go
                        onClick={() =>
                          act.run(
                            `${B}/exports/${encodeURIComponent(idOf(r))}/run`,
                            "POST",
                            undefined,
                            "The export ran.",
                          )
                        }
                        busy={act.busy}
                      >
                        Run the export
                      </Go>
                    ) : null
                  }
                />
              )}
            </Loaded>
          </Block>
        </div>
        <FormCard
          title="Ask to export data"
          submit="Send for approval"
          busy={act.busy}
          disabled={dataset.trim().length < 3 || purpose.trim().length < 10}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/exports`,
                "POST",
                {
                  dataset: dataset.trim(),
                  purpose: purpose.trim(),
                  ...(fields.filter((f) => f.trim()).length
                    ? { fields: fields.map((f) => f.trim()).filter(Boolean) }
                    : {}),
                },
                "Sent for approval.",
              )
            ) {
              setDataset("");
              setPurpose("");
              setFields([]);
            }
          }}
        >
          <Field label="Which data" value={dataset} onChange={setDataset} required max={120} />
          <Field
            label="What it is for"
            value={purpose}
            onChange={setPurpose}
            area
            rows={3}
            max={500}
            required
            hint="At least 10 characters."
          />
          <LineList
            label="Only these fields (optional)"
            items={fields}
            onChange={setFields}
            max={50}
            addLabel="Add a field"
          />
          <Hint>Leave the fields empty to ask for the standard set.</Hint>
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- sharing ---------- */
function Sharing() {
  const [status, setStatus] = useState("");
  const q = useGet<unknown>(`${B}/sharing-approvals${status ? `?status=${status}` : ""}`, [status]);
  const soon = useGet<unknown>(`${B}/sharing-approvals/expiring`);
  const act = useAction(() => {
    q.reload();
    soon.reload();
  });
  const [recipient, setRecipient] = useState("");
  const [dataset, setDataset] = useState("");
  const [purpose, setPurpose] = useState("");
  const [basis, setBasis] = useState("consent");
  const [agreement, setAgreement] = useState("");
  const [days, setDays] = useState<Record<string, string>>({});
  const [revoke, setRevoke] = useState("");
  const rows = listIn(q.data);
  const expiring = listIn(soon.data);
  return (
    <div className="space-y-4">
      {expiring.length > 0 && (
        <Banner
          tone="warn"
          title={
            expiring.length === 1
              ? "One approval ends within 14 days"
              : `${expiring.length} approvals end within 14 days`
          }
        >
          {expiring
            .map((e) => `${pick(e, "recipient")} (${daysUntil(e.expiresAt) ?? 0} days)`)
            .join(", ")}
        </Banner>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {[
          ["", "All"],
          ["pending", "Waiting"],
          ["approved", "Approved"],
          ["rejected", "Rejected"],
          ["revoked", "Withdrawn"],
        ].map(([v, l]) => (
          <Chip key={v} on={status === v} onClick={() => setStatus(v)}>
            {l}
          </Chip>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No approvals."
              title={(r) => `${pick(r, "dataset")} → ${pick(r, "recipient")}`}
              status={(r) => pick(r, "status")}
              meta={(r) => [
                {
                  k: "Basis",
                  v: BASES.find((b) => b.id === pick(r, "basis"))?.label ?? pick(r, "basis"),
                },
                { k: "Agreement", v: pick(r, "agreementRef") || "—" },
                { k: "Until", v: r.expiresAt ? stampOf(r.expiresAt) : "—" },
              ]}
              body={(r) => (
                <div className="space-y-2">
                  <p className="text-sm">{pick(r, "purpose")}</p>
                  {revoke === idOf(r) && (
                    <NoteBox
                      labelText="Why is this being withdrawn?"
                      submit="Withdraw the approval"
                      danger
                      min={5}
                      busy={act.busy}
                      onSubmit={async (reason) => {
                        if (
                          await act.run(
                            `${B}/sharing-approvals/${encodeURIComponent(idOf(r))}/revoke`,
                            "POST",
                            { reason },
                            "Approval withdrawn.",
                          )
                        )
                          setRevoke("");
                      }}
                    />
                  )}
                </div>
              )}
              actions={(r) => {
                const st = pick(r, "status");
                return (
                  <>
                    {(st === "pending" || st === "requested") && (
                      <>
                        <input
                          className="input w-20"
                          aria-label="Days it lasts"
                          inputMode="numeric"
                          placeholder="Days"
                          value={days[idOf(r)] ?? "90"}
                          onChange={(e) =>
                            setDays({ ...days, [idOf(r)]: e.target.value.replace(/\D/g, "") })
                          }
                        />
                        <Go
                          onClick={() =>
                            act.run(
                              `${B}/sharing-approvals/${encodeURIComponent(idOf(r))}/decide`,
                              "POST",
                              { approve: true, days: Number(days[idOf(r)] ?? 90) || 90 },
                              "Approved.",
                            )
                          }
                          busy={act.busy}
                        >
                          Approve
                        </Go>
                        <TwoStep
                          label="Reject"
                          danger
                          sure="Yes, reject"
                          onYes={() =>
                            act.run(
                              `${B}/sharing-approvals/${encodeURIComponent(idOf(r))}/decide`,
                              "POST",
                              { approve: false },
                              "Rejected.",
                            )
                          }
                        />
                      </>
                    )}
                    {st === "approved" && (
                      <Go quiet onClick={() => setRevoke(revoke === idOf(r) ? "" : idOf(r))}>
                        Withdraw
                      </Go>
                    )}
                  </>
                );
              }}
            />
          )}
        </Loaded>
        <FormCard
          title="Ask to share data with someone"
          submit="Send for approval"
          busy={act.busy}
          disabled={
            recipient.trim().length < 3 ||
            dataset.trim().length < 3 ||
            purpose.trim().length < 10 ||
            (basis === "contract" && !agreement.trim())
          }
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/sharing-approvals`,
                "POST",
                {
                  recipient: recipient.trim(),
                  dataset: dataset.trim(),
                  purpose: purpose.trim(),
                  basis,
                  ...(agreement.trim() ? { agreementRef: agreement.trim() } : {}),
                },
                "Sent for approval.",
              )
            ) {
              setRecipient("");
              setDataset("");
              setPurpose("");
              setAgreement("");
            }
          }}
        >
          <Field label="Who gets it" value={recipient} onChange={setRecipient} required max={120} />
          <Field label="Which data" value={dataset} onChange={setDataset} required max={120} />
          <Field
            label="What for"
            value={purpose}
            onChange={setPurpose}
            area
            rows={3}
            max={500}
            required
          />
          <Select label="On what basis" value={basis} onChange={setBasis} options={BASES} />
          {basis === "contract" && (
            <Field
              label="Agreement reference"
              value={agreement}
              onChange={setAgreement}
              required
              max={80}
            />
          )}
          <Hint>Approvals last for a set number of days and then end by themselves.</Hint>
        </FormCard>
      </div>
      <Aside>
        An approved share is checked each time data is sent. When it ends, sharing stops.
      </Aside>
    </div>
  );
}

export default function GovLifecycle() {
  const [part, setPart] = useState("archive");
  const parts = [
    { id: "archive", label: "Archiving" },
    { id: "holds", label: "Legal holds" },
    { id: "dispose", label: "Secure disposal" },
    { id: "exports", label: "Export approvals" },
    { id: "sharing", label: "Sharing approvals" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Record life cycle">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "archive" && <Archival />}
      {part === "holds" && <Holds />}
      {part === "dispose" && <Disposal />}
      {part === "exports" && <Exports />}
      {part === "sharing" && <Sharing />}
    </div>
  );
}
