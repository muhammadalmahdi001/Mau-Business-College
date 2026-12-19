// B2 HRM-004 / HRM-005 / HRM-011 / HRM-022 — one staff member's file: documents, contracts, departments and assets.
// Routes called: GET /registry-b2-hr/files/:id, POST /files/:id/documents, POST /documents/:id/supersede, GET /files/:id/access-log,
//   GET/POST /people/:id/contracts, POST /contracts/:id/end, GET/POST /people/:id/assignments, POST /assignments/:id/end,
//   GET/POST /people/:id/assets, POST /assets/:id/return, GET /department-options, GET /files/health
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day, when } from "../ui51";
import { Card, Check, Field, Figure, FigureRow, Meter, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, tone, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
const TABS = [
  { id: "file", label: "Documents" },
  { id: "contracts", label: "Contracts" },
  { id: "departments", label: "Departments" },
  { id: "assets", label: "Assets" },
  { id: "log", label: "Who opened this file" },
];

export default function HrPersonnelFileScreen() {
  const [p, setP] = useState<Person | null>(null);
  const [tab, setTab] = useState("file");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Personnel files"
        intro="Documents, contracts, department history and college assets for one staff member. Every time a file is opened it is logged."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <StaffPicker picked={p?.id} onPick={setP} base={BASE} />
        <div className="space-y-3">
          {p ? (
            <>
              <h2 className="font-display text-lg">{p.name}</h2>
              <Tabs tabs={TABS} value={tab} onChange={setTab} label="Personnel file" />
              {tab === "file" && <Docs key={p.id} id={p.id} />}
              {tab === "contracts" && <Contracts key={p.id} id={p.id} />}
              {tab === "departments" && <Departments key={p.id} id={p.id} />}
              {tab === "assets" && <Assets key={p.id} id={p.id} />}
              {tab === "log" && <Log key={p.id} id={p.id} />}
            </>
          ) : (
            <Hint>Find a staff member to open their file.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}

type FileData = {
  person: {
    name: string;
    email: string;
    role: string;
    staffNumber?: string | null;
    department?: string | null;
    title?: string | null;
    hireDate?: string | null;
  };
  completeness: { complete: boolean; missing: string[]; percent: number };
  expiring: { id: string; title: string; expiresAt: string }[];
  hiddenCount: number;
  documents: {
    id: string;
    category: string;
    title: string;
    fileUrl: string;
    confidential: boolean;
    expiresAt: string | null;
    uploadedBy: string;
    createdAt: string;
  }[];
};
const CATS = ["identity", "academic", "contract", "medical", "disciplinary", "other"];

function Docs({ id }: { id: string }) {
  const q = useGet<FileData>(`${BASE}/files/${id}`, [id]);
  const [f, setF] = useState({
    category: "identity",
    title: "",
    fileUrl: "",
    expiresAt: "",
    confidential: false,
  });
  const act = useAction(() => {
    setF({ ...f, title: "", fileUrl: "", expiresAt: "" });
    q.reload();
  });
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          <p className="text-sm text-ink/75">
            {d.person.title ?? d.person.role} · {d.person.department ?? "no department"} ·{" "}
            {d.person.email}
            {d.person.staffNumber ? ` · staff no. ${d.person.staffNumber}` : ""}
          </p>
          <Meter
            value={d.completeness.percent}
            label={
              d.completeness.complete
                ? "File is complete"
                : `File is missing: ${d.completeness.missing.join(", ")}`
            }
            tone={d.completeness.complete ? "ok" : "warn"}
          />
          {d.expiring.length > 0 && (
            <Banner tone="warn" title="Documents expiring within 60 days">
              {d.expiring.map((e) => `${e.title} (${day(e.expiresAt)})`).join("; ")}
            </Banner>
          )}
          {d.hiddenCount > 0 && (
            <Hint>
              {d.hiddenCount} confidential document{d.hiddenCount === 1 ? " is" : "s are"} hidden
              from your view.
            </Hint>
          )}
          <Card title="Add a document">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Category
                <select
                  className="input mt-1 w-full"
                  value={f.category}
                  onChange={(e) => setF({ ...f, category: e.target.value })}
                >
                  {CATS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <Field
                label="Title"
                value={f.title}
                onChange={(v) => setF({ ...f, title: v })}
                max={150}
              />
              <Field
                label="Stored file address"
                value={f.fileUrl}
                onChange={(v) => setF({ ...f, fileUrl: v })}
                hint="The address returned after you upload the scan, starting with / or https."
              />
              <Field
                label="Expires on (optional)"
                type="date"
                value={f.expiresAt}
                onChange={(v) => setF({ ...f, expiresAt: v })}
              />
            </div>
            <Check
              label="Confidential (only HR and the Principal can see it)"
              checked={f.confidential}
              onChange={(v) => setF({ ...f, confidential: v })}
              hint="Medical and disciplinary documents are confidential automatically."
            />
            <button
              type="button"
              disabled={act.busy}
              className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
              onClick={() =>
                void act.run(
                  `${BASE}/files/${id}/documents`,
                  "POST",
                  {
                    category: f.category,
                    title: f.title,
                    fileUrl: f.fileUrl,
                    expiresAt: f.expiresAt
                      ? new Date(`${f.expiresAt}T00:00:00`).toISOString()
                      : null,
                    confidential: f.confidential || undefined,
                  },
                  "Document added.",
                )
              }
            >
              Add
            </button>
            <Notice msg={act.msg} err={act.err} />
          </Card>
          {d.documents.length === 0 ? (
            <Empty>No documents on file.</Empty>
          ) : (
            <ul className="space-y-2">
              {d.documents.map((x) => (
                <li key={x.id} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {x.title} <ToneBadge text={x.category} tone="neutral" />
                    {x.confidential && <ToneBadge text="Confidential" tone="warn" />}
                  </p>
                  <p className="text-xs text-ink/65">
                    Added {when(x.createdAt)} by {x.uploadedBy}
                    {x.expiresAt ? ` · expires ${day(x.expiresAt)}` : ""}
                  </p>
                  <div className="mt-1 flex gap-4">
                    <a className="underline" href={x.fileUrl} target="_blank" rel="noreferrer">
                      Open the file
                    </a>
                    <TwoStep
                      label="Replace (archive this one)"
                      sure="Yes, archive"
                      onYes={() =>
                        void act.run(
                          `${BASE}/documents/${x.id}/supersede`,
                          "POST",
                          undefined,
                          "Archived. Add the replacement.",
                        )
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Loaded>
  );
}

type Contract = {
  id: string;
  type: string;
  startDate: string;
  endDate: string | null;
  noticeDays: number;
  terms: string | null;
  status: string;
  endedReason: string | null;
  state: string;
  daysLeft: number | null;
};
function Contracts({ id }: { id: string }) {
  const q = useGet<Contract[]>(`${BASE}/people/${id}/contracts`, [id]);
  const [f, setF] = useState({
    contractType: "fixed_term",
    startDate: "",
    endDate: "",
    noticeDays: "30",
    terms: "",
  });
  const [why, setWhy] = useState("");
  const act = useAction(() => {
    setF({ ...f, startDate: "", endDate: "", terms: "" });
    q.reload();
  });
  return (
    <div className="space-y-3">
      <Card title="New contract">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Type
            <select
              className="input mt-1 w-full"
              value={f.contractType}
              onChange={(e) => setF({ ...f, contractType: e.target.value })}
            >
              {["permanent", "fixed_term", "probation", "casual", "consultant"].map((c) => (
                <option key={c} value={c}>
                  {c.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Notice (days)"
            type="number"
            value={f.noticeDays}
            onChange={(v) => setF({ ...f, noticeDays: v })}
          />
          <Field
            label="Starts"
            type="date"
            value={f.startDate}
            onChange={(v) => setF({ ...f, startDate: v })}
          />
          <Field
            label="Ends (not for permanent)"
            type="date"
            value={f.endDate}
            onChange={(v) => setF({ ...f, endDate: v })}
          />
        </div>
        <Field
          label="Key terms"
          value={f.terms}
          onChange={(v) => setF({ ...f, terms: v })}
          area
          rows={3}
          max={3000}
        />
        <button
          type="button"
          disabled={act.busy || !f.startDate}
          className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/people/${id}/contracts`,
              "POST",
              {
                contractType: f.contractType,
                startDate: f.startDate,
                endDate: f.endDate || null,
                noticeDays: Number(f.noticeDays),
                terms: f.terms || undefined,
              },
              "Contract recorded.",
            )
          }
        >
          Record contract
        </button>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q} empty={<Empty>No contracts recorded.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No contracts recorded.</Empty>
          ) : (
            rows.map((c) => (
              <Card
                key={c.id}
                title={`${c.type.replace("_", " ")} contract`}
                action={<ToneBadge text={c.state} tone={tone(c.state)} />}
              >
                <p className="text-sm">
                  {day(c.startDate)} to {c.endDate ? day(c.endDate) : "no end date"} ·{" "}
                  {c.noticeDays} days' notice
                  {c.daysLeft !== null && c.status === "active" ? ` · ${c.daysLeft} days left` : ""}
                </p>
                {c.terms && <p className="text-sm text-ink/75">{c.terms}</p>}
                {c.endedReason && <p className="text-xs">Ended: {c.endedReason}</p>}
                {c.status === "active" && (
                  <div className="mt-2 space-y-1">
                    <Field label="Reason for ending" value={why} onChange={setWhy} max={300} />
                    <TwoStep
                      label="End this contract"
                      sure="Yes, end it"
                      danger
                      disabled={why.trim().length < 5 || act.busy}
                      onYes={() =>
                        void act.run(
                          `${BASE}/contracts/${c.id}/end`,
                          "POST",
                          { reason: why },
                          "Contract ended.",
                        )
                      }
                    />
                  </div>
                )}
              </Card>
            ))
          )
        }
      </Loaded>
    </div>
  );
}

type Assign = {
  id: string;
  department: string;
  position: string;
  isPrimary: boolean;
  startDate: string;
  endDate: string | null;
  current: boolean;
  reason: string | null;
  assignedBy: string;
};
function Departments({ id }: { id: string }) {
  const q = useGet<Assign[]>(`${BASE}/people/${id}/assignments`, [id]);
  const depts = useGet<{ id: string; name: string }[]>(`${BASE}/department-options`);
  const [f, setF] = useState({
    departmentId: "",
    positionTitle: "",
    isPrimary: true,
    startDate: "",
    reason: "",
  });
  const [endOn, setEndOn] = useState("");
  const [why, setWhy] = useState("");
  const act = useAction(() => {
    setF({ ...f, positionTitle: "", reason: "" });
    q.reload();
  });
  return (
    <div className="space-y-3">
      <Card title="Assign to a department">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Department
            <select
              className="input mt-1 w-full"
              value={f.departmentId}
              onChange={(e) => setF({ ...f, departmentId: e.target.value })}
            >
              <option value="">Choose</option>
              {depts.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Position"
            value={f.positionTitle}
            onChange={(v) => setF({ ...f, positionTitle: v })}
            max={120}
          />
          <Field
            label="Starts"
            type="date"
            value={f.startDate}
            onChange={(v) => setF({ ...f, startDate: v })}
          />
          <Field
            label="Reason"
            value={f.reason}
            onChange={(v) => setF({ ...f, reason: v })}
            max={300}
          />
        </div>
        <Check
          label="This is their main department"
          checked={f.isPrimary}
          onChange={(v) => setF({ ...f, isPrimary: v })}
        />
        <button
          type="button"
          disabled={act.busy || !f.departmentId || !f.startDate}
          className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/people/${id}/assignments`,
              "POST",
              {
                departmentId: f.departmentId,
                positionTitle: f.positionTitle,
                isPrimary: f.isPrimary,
                startDate: f.startDate,
                reason: f.reason || undefined,
              },
              "Assigned and the staff member told.",
            )
          }
        >
          Assign
        </button>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q} empty={<Empty>No assignments yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No assignments yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li key={a.id} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {a.position}, {a.department}{" "}
                    {a.isPrimary && <ToneBadge text="Main" tone="ok" />}{" "}
                    {!a.current && <ToneBadge text="Ended" tone="neutral" />}
                  </p>
                  <p className="text-xs text-ink/65">
                    {day(a.startDate)} to {a.endDate ? day(a.endDate) : "present"} · set by{" "}
                    {a.assignedBy}
                    {a.reason ? ` · ${a.reason}` : ""}
                  </p>
                  {a.current && (
                    <div className="mt-1 flex flex-wrap items-end gap-2">
                      <Field label="End on" type="date" value={endOn} onChange={setEndOn} />
                      <Field label="Reason" value={why} onChange={setWhy} max={300} />
                      <TwoStep
                        label="End this assignment"
                        sure="Yes, end it"
                        disabled={!endOn || why.trim().length < 5}
                        onYes={() =>
                          void act.run(
                            `${BASE}/assignments/${a.id}/end`,
                            "POST",
                            { endDate: endOn, reason: why },
                            "Assignment ended.",
                          )
                        }
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

type Asset = {
  id: string;
  name: string;
  tag: string;
  assignedAt: string;
  returnedAt: string | null;
  condition: string | null;
  note: string | null;
};
function Assets({ id }: { id: string }) {
  const q = useGet<Asset[]>(`${BASE}/people/${id}/assets`, [id]);
  const [f, setF] = useState({ assetName: "", assetTag: "", note: "" });
  const [cond, setCond] = useState("good");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setF({ assetName: "", assetTag: "", note: "" });
    q.reload();
  });
  return (
    <div className="space-y-3">
      <Card title="Issue an asset">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label="What is it?"
            value={f.assetName}
            onChange={(v) => setF({ ...f, assetName: v })}
            max={120}
          />
          <Field
            label="Asset tag"
            value={f.assetTag}
            onChange={(v) => setF({ ...f, assetTag: v })}
            max={30}
          />
          <Field label="Note" value={f.note} onChange={(v) => setF({ ...f, note: v })} max={300} />
        </div>
        <button
          type="button"
          disabled={act.busy}
          className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/people/${id}/assets`,
              "POST",
              { assetName: f.assetName, assetTag: f.assetTag, note: f.note || undefined },
              "Asset recorded.",
            )
          }
        >
          Issue
        </button>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q} empty={<Empty>No assets issued.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No assets issued.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li key={a.id} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {a.name} · {a.tag}{" "}
                    <ToneBadge
                      text={a.returnedAt ? `Returned (${a.condition})` : "With the staff member"}
                      tone={a.returnedAt ? tone(a.condition ?? "good") : "warn"}
                    />
                  </p>
                  <p className="text-xs text-ink/65">
                    Issued {day(a.assignedAt)}
                    {a.returnedAt ? ` · returned ${day(a.returnedAt)}` : ""}
                    {a.note ? ` · ${a.note}` : ""}
                  </p>
                  {!a.returnedAt && (
                    <div className="mt-1 flex flex-wrap items-end gap-2">
                      <label className="text-xs">
                        Condition
                        <select
                          className="input block"
                          value={cond}
                          onChange={(e) => setCond(e.target.value)}
                        >
                          <option value="good">Good</option>
                          <option value="damaged">Damaged</option>
                          <option value="lost">Lost</option>
                        </select>
                      </label>
                      <Field
                        label="Note (needed if damaged or lost)"
                        value={note}
                        onChange={setNote}
                        max={300}
                      />
                      <button
                        type="button"
                        disabled={act.busy}
                        className="min-h-[44px] border border-navy px-3 text-navy"
                        onClick={() =>
                          void act.run(
                            `${BASE}/assets/${a.id}/return`,
                            "POST",
                            { condition: cond, note: note || undefined },
                            "Return recorded.",
                          )
                        }
                      >
                        Receive it back
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Log({ id }: { id: string }) {
  const q = useGet<{ id: string; who: string; role: string; action: string; at: string }[]>(
    `${BASE}/files/${id}/access-log`,
    [id],
  );
  return (
    <Loaded q={q} empty={<Empty>Nobody has opened this file.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Nobody has opened this file.</Empty>
        ) : (
          <ul className="divide-y divide-line border border-line bg-white text-sm">
            {rows.map((r) => (
              <li key={r.id} className="p-2">
                {when(r.at)} · {r.who} ({r.role.replace(/_/g, " ").toLowerCase()}) · {r.action}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

export function FileHealthStrip() {
  const q = useGet<
    { userId: string; name: string; percent: number; missing: string[]; expiring: number }[]
  >(`${BASE}/files/health`);
  return (
    <Loaded q={q}>
      {(rows) => (
        <FigureRow>
          <Figure
            label="Complete files"
            value={rows.filter((r) => r.percent === 100).length}
            tone="ok"
          />
          <Figure
            label="Incomplete files"
            value={rows.filter((r) => r.percent < 100).length}
            tone={rows.some((r) => r.percent < 100) ? "warn" : "ok"}
          />
          <Figure
            label="Files with documents expiring"
            value={rows.filter((r) => r.expiring > 0).length}
            tone="warn"
          />
        </FigureRow>
      )}
    </Loaded>
  );
}
