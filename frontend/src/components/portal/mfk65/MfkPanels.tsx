// A65 MFK — KUCCPS codes, books of account, media library. Real routes: GET /kuccps/batches, GET /kuccps/programme-codes, PATCH /kuccps/programme-codes/:programmeId,
// GET|POST /ledger/accounts, GET /ledger/trial-balance, GET|POST /ledger/entries, GET /ledger/audit-trail, GET /media/library, GET /media/:id/url, DELETE /media/:id.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, nice, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { apiFetch } from "../../../lib/api";
import { KU } from "./kuccpsRoutes";
import { LG } from "./ledgerRoutes";
import { MD } from "./mediaRoutes";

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
const money = (v: unknown) =>
  num(v).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function KuccpsCodesPanel() {
  const [n, setN] = useState(0);
  const codes = useGet<unknown>(KU.getProgrammeCodes, [n]);
  const batches = useGet<unknown>(KU.getBatches, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [edit, setEdit] = useState<{ id: string; code: string } | null>(null);
  const rows = rowsOf(codes.data);
  const b = rec(batches.data);
  const bad = edit && edit.code.trim().length > 40 ? "A code is at most 40 characters." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        Until KUCCPS gives a programme a code, the intake export uses the programme's internal name
        and tells you how many rows did that.
      </Banner>
      <Loaded q={codes}>
        {() =>
          rows.length === 0 ? (
            <Empty>No programme exists yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((p) => (
                <li key={str(p.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{str(p.name)}</span>
                    <span className="flex items-center gap-2">
                      {str(p.kuccpsCode) ? (
                        <StatusPill status={str(p.kuccpsCode)} />
                      ) : (
                        <span className="text-xs text-ink/60">No code yet</span>
                      )}
                      {edit?.id !== str(p.id) && (
                        <Go
                          quiet
                          onClick={() => setEdit({ id: str(p.id), code: str(p.kuccpsCode) })}
                        >
                          {str(p.kuccpsCode) ? "Change code" : "Set code"}
                        </Go>
                      )}
                    </span>
                  </div>
                  {edit?.id === str(p.id) && (
                    <div className="mt-2 space-y-2">
                      <Field
                        label="KUCCPS programme code"
                        value={edit.code}
                        onChange={(v) => setEdit({ id: edit.id, code: v })}
                        max={40}
                        hint="Leave empty to clear the code."
                      />
                      {bad && <p className="text-xs text-ink/60">Saving is off because: {bad}</p>}
                      <div className="flex gap-2">
                        <Go
                          busy={act.busy}
                          disabled={!!bad}
                          onClick={async () => {
                            if (
                              await act.run(
                                KU.patchProgrammeCodes(edit.id),
                                "PATCH",
                                { kuccpsCode: edit.code.trim() || null },
                                "Code saved.",
                              )
                            )
                              setEdit(null);
                          }}
                        >
                          Save
                        </Go>
                        <Go quiet onClick={() => setEdit(null)}>
                          Cancel
                        </Go>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Section title="Recent exports and imports">
        <Loaded q={batches}>
          {() => (
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <h4 className="mb-1 text-sm font-medium">Exports to KUCCPS</h4>
                {rowsOf(b.exports).length === 0 ? (
                  <Empty>None yet.</Empty>
                ) : (
                  <AutoTable rows={rowsOf(b.exports)} caption="Exports" skip={["id"]} />
                )}
              </div>
              <div>
                <h4 className="mb-1 text-sm font-medium">Placement files received</h4>
                {rowsOf(b.imports).length === 0 ? (
                  <Empty>None yet.</Empty>
                ) : (
                  <AutoTable rows={rowsOf(b.imports)} caption="Imports" skip={["id"]} />
                )}
              </div>
            </div>
          )}
        </Loaded>
      </Section>
    </div>
  );
}

const TYPES = [
  { id: "asset", label: "Asset" },
  { id: "liability", label: "Liability" },
  { id: "equity", label: "Equity" },
  { id: "revenue", label: "Revenue" },
  { id: "expense", label: "Expense" },
];
type Line = { debit: string; credit: string; amount: string };

export function BooksPanel() {
  const [n, setN] = useState(0);
  const accts = useGet<unknown>(LG.getAccounts, [n]);
  const tb = useGet<unknown>(LG.getTrialBalance, [n]);
  const entries = useGet<unknown>(LG.getEntries, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [acc, setAcc] = useState({ code: "", name: "", type: "expense" });
  const [desc, setDesc] = useState("");
  const [lines, setLines] = useState<Line[]>([{ debit: "", credit: "", amount: "" }]);
  const [tab, setTab] = useState("tb");
  const list = rowsOf(accts.data);
  const opts = list.map((a) => ({ id: str(a.id), label: `${str(a.code)} ${str(a.name)}` }));
  const aBad =
    acc.code.trim().length < 2
      ? "Give the account a code of at least 2 characters."
      : acc.name.trim().length < 2
        ? "Give the account a name."
        : list.some((a) => str(a.code) === acc.code.trim())
          ? "That code is already used."
          : "";
  const lineBad = (l: Line) =>
    !l.debit && !l.credit
      ? "Choose an account"
      : l.debit && l.credit && l.debit === l.credit
        ? "The two accounts must differ"
        : !(Number(l.amount) > 0)
          ? "Amount must be above zero"
          : "";
  const eBad =
    desc.trim().length < 3
      ? "Describe the entry in at least 3 characters."
      : lines.map(lineBad).find(Boolean)
        ? `Line ${lines.findIndex((l) => lineBad(l)) + 1}: ${lines.map(lineBad).find(Boolean)}.`
        : "";
  const t = rec(tb.data);
  const es = rowsOf(entries.data);
  const set = (i: number, k: keyof Line) => (v: string) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="mfk-books"
        value={tab}
        onChange={setTab}
        options={[
          { id: "tb", label: "Trial balance" },
          { id: "en", label: "Journal" },
          { id: "post", label: "Post an entry" },
          { id: "ac", label: "Accounts" },
        ]}
      />
      {tab === "tb" && (
        <Loaded q={tb}>
          {() => (
            <div className="space-y-2">
              <Tally
                items={[
                  { k: "Debits", v: money(t.totalDebit ?? t.debits) },
                  { k: "Credits", v: money(t.totalCredit ?? t.credits) },
                  { k: "Balanced", v: t.balanced === false ? "No" : "Yes" },
                ]}
              />
              {rowsOf(t.rows ?? t.accounts).length === 0 ? (
                <Empty>No account has a balance yet.</Empty>
              ) : (
                <AutoTable
                  rows={rowsOf(t.rows ?? t.accounts)}
                  caption="Trial balance"
                  skip={["id", "accountId"]}
                />
              )}
            </div>
          )}
        </Loaded>
      )}
      {tab === "en" && (
        <Loaded q={entries}>
          {() =>
            es.length === 0 ? (
              <Empty>No journal entry has been posted.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {es.map((e) => (
                  <li key={str(e.id)} className="rounded border border-line bg-white p-3">
                    <div className="flex justify-between">
                      <span className="font-medium">{str(e.description)}</span>
                      <span className="text-xs text-ink/60">{dayOnly(str(e.date))}</span>
                    </div>
                    <ul className="mt-1 text-xs">
                      {rowsOf(e.lines).map((l) => (
                        <li key={str(l.id)}>
                          {str(rec(l.debitAccount).name)
                            ? `Debit ${str(rec(l.debitAccount).name)}`
                            : `Credit ${str(rec(l.creditAccount).name)}`}{" "}
                          · {money(l.amount)}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
      {tab === "post" && (
        <FormCard
          title="Post an adjusting entry"
          submit="Post the entry"
          busy={act.busy}
          disabled={!!eBad}
          onSubmit={async () => {
            const body = {
              description: desc.trim(),
              lines: lines.flatMap((l) =>
                l.debit && l.credit
                  ? [
                      { debitAccountId: l.debit, amount: Number(l.amount) },
                      { creditAccountId: l.credit, amount: Number(l.amount) },
                    ]
                  : [
                      {
                        ...(l.debit ? { debitAccountId: l.debit } : { creditAccountId: l.credit }),
                        amount: Number(l.amount),
                      },
                    ],
              ),
            };
            if (await act.run(LG.postEntries, "POST", body, "Entry posted.")) {
              setDesc("");
              setLines([{ debit: "", credit: "", amount: "" }]);
            }
          }}
        >
          <Banner>
            Every entry must balance: what is debited must equal what is credited. It goes on the
            finance audit trail with your name.
          </Banner>
          {eBad && <p className="text-xs text-ink/60">Posting is off because: {eBad}</p>}
          <Field label="What is this entry for?" value={desc} onChange={setDesc} />
          {lines.map((l, i) => (
            <fieldset key={i} className="space-y-2 rounded border border-line p-2">
              <legend className="px-1 text-xs">Line {i + 1}</legend>
              <Choose1
                label="Debit (money goes to)"
                value={l.debit}
                onChange={set(i, "debit")}
                options={opts}
                none="—"
                wide
              />
              <Choose1
                label="Credit (money comes from)"
                value={l.credit}
                onChange={set(i, "credit")}
                options={opts}
                none="—"
                wide
              />
              <Field label="Amount" type="number" value={l.amount} onChange={set(i, "amount")} />
              {lines.length > 1 && (
                <TwoStep
                  label="Remove this line"
                  sure="Yes"
                  danger
                  onYes={() => setLines(lines.filter((_, j) => j !== i))}
                />
              )}
            </fieldset>
          ))}
          <Go quiet onClick={() => setLines([...lines, { debit: "", credit: "", amount: "" }])}>
            Add a line
          </Go>
        </FormCard>
      )}
      {tab === "ac" && (
        <>
          <Loaded q={accts}>
            {() =>
              list.length === 0 ? (
                <Empty>No account exists.</Empty>
              ) : (
                <AutoTable
                  rows={list}
                  caption="Chart of accounts"
                  only={["code", "name", "type"]}
                />
              )
            }
          </Loaded>
          <FormCard
            title="Add an account"
            submit="Add account"
            busy={act.busy}
            disabled={!!aBad}
            onSubmit={async () => {
              if (
                await act.run(
                  LG.postAccounts,
                  "POST",
                  { code: acc.code.trim(), name: acc.name.trim(), type: acc.type },
                  "Account added.",
                )
              )
                setAcc({ code: "", name: "", type: "expense" });
            }}
          >
            {aBad && (acc.code || acc.name) && (
              <p className="text-xs text-ink/60">Adding is off because: {aBad}</p>
            )}
            <Field label="Code" value={acc.code} onChange={(v) => setAcc({ ...acc, code: v })} />
            <Field label="Name" value={acc.name} onChange={(v) => setAcc({ ...acc, name: v })} />
            <Select
              label="Kind"
              value={acc.type}
              onChange={(v) => setAcc({ ...acc, type: v })}
              options={TYPES}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function FinanceTrailPanel() {
  const [action, setAction] = useState("");
  const q = useGet<unknown>(
    `${LG.getAuditTrail}${action.trim() ? `?action=${encodeURIComponent(action.trim())}` : ""}`,
    [action],
  );
  const rows = rowsOf(q.data);
  return (
    <div className="space-y-3">
      <Field
        label="Show only this action"
        value={action}
        onChange={setAction}
        hint="For example MANUAL_JOURNAL_ENTRY. Leave empty to see everything."
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No finance action matches.</Empty>
          ) : (
            <ul className="space-y-1 text-xs">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                  <span className="font-medium">{nice(str(r.action))}</span> ·{" "}
                  {str(rec(r.user).email)} · {stamp(str(r.createdAt))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

const KINDS = [
  { id: "", label: "Any kind" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
  { id: "image", label: "Image" },
  { id: "document", label: "Document" },
  { id: "archive", label: "Archive" },
];
export function MediaLibraryPanel() {
  const courses = useCourseList();
  const [n, setN] = useState(0);
  const [f, setF] = useState({ q: "", kind: "", course: "" });
  const [page, setPage] = useState(1);
  const qs = [
    f.q.trim() && `q=${encodeURIComponent(f.q.trim())}`,
    f.kind && `kind=${f.kind}`,
    f.course && `courseId=${f.course}`,
    `page=${page}`,
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(`${MD.getLibrary}?${qs}`, [qs, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [err, setErr] = useState("");
  const d = rec(q.data);
  const items = rowsOf(d.items);
  const pages = Math.max(1, Math.ceil(num(d.total) / (num(d.pageSize) || 24)));
  const upd = (k: keyof typeof f) => (v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };
  const open = async (id: string) => {
    setErr("");
    try {
      const r = rec(await apiFetch(MD.getUrl(id)));
      const u = str(r.url);
      if (u) window.open(u, "_blank", "noopener");
      else setErr("No link came back for that file.");
    } catch (e) {
      setErr((e as Error).message || "The file could not be opened.");
    }
  };
  return (
    <div className="space-y-3">
      <Status act={act} />
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="File name" value={f.q} onChange={upd("q")} />
        <Select label="Kind" value={f.kind} onChange={upd("kind")} options={KINDS} />
        <Choose1
          label="Course"
          value={f.course}
          onChange={upd("course")}
          options={courses.options}
          none="Any course"
        />
      </div>
      <Banner>
        A file that is still used by a lesson, hand-in or feedback cannot be deleted; the message
        will say where it is used.
      </Banner>
      <Loaded q={q}>
        {() =>
          items.length === 0 ? (
            <Empty>No file matches.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {items.map((a) => (
                <li
                  key={str(a.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3"
                >
                  <span>
                    {str(a.originalName ?? a.name)}{" "}
                    <span className="text-xs text-ink/60">
                      {nice(str(a.kind))} ·{" "}
                      {Math.max(1, Math.round(num(a.sizeBytes ?? a.size) / 1024))} KB ·{" "}
                      {dayOnly(str(a.createdAt))}
                    </span>
                  </span>
                  <span className="flex gap-2">
                    <Go quiet onClick={() => void open(str(a.id))}>
                      Open
                    </Go>
                    <TwoStep
                      label="Delete"
                      sure="Yes, delete it"
                      danger
                      onYes={() =>
                        void act.run(
                          MD.deleteRoot(str(a.id)),
                          "DELETE",
                          undefined,
                          "File moved to the recovery bin.",
                        )
                      }
                    />
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <div className="flex items-center gap-2">
        <Go quiet disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </Go>
        <span className="text-sm">
          Page {page} of {pages}
        </span>
        <Go quiet disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </Go>
      </div>
    </div>
  );
}
