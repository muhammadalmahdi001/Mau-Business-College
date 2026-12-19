// B3 HRM-023 — ask for, approve and open confidential personnel papers; every opening is logged.
// Routes called: GET /registry-b3-hr/doc-access/{mine,queue,log,categories/:id,requests/:id/documents}; POST /doc-access/requests, /requests/:id/{decide,revoke}, /requests/:id/open/:docId
import { useState } from "react";
import { apiFetch } from "../../../lib/api";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Field, Chip } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, SelectField, tone } from "../b3shared";

const BASE = "/registry-b3-hr";
type Mine = {
  id: string;
  owner: string;
  categoryLabel: string;
  reason: string;
  status: string;
  expiresAt: string | null;
  decisionNote: string | null;
  createdAt: string;
};
type Queued = Mine & { requester: string; decidedBy: string };
type Cat = { id: string; label: string; documents: number };
type Doc = { id: string; title: string; uploadedAt: string };
type Log = {
  id: string;
  owner: string;
  viewer: string;
  document: string;
  category: string;
  at: string;
};

export default function DocAccessScreen() {
  const [tab, setTab] = useState("mine");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Confidential personnel papers"
        intro="Medical, disciplinary and similar papers are closed by default. Ask for a reason-bound, time-limited look. HR or the Principal decides, and every opening is written to the access log."
      />
      <Tabs
        label="Document access"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "mine", label: "My requests" },
          { id: "queue", label: "Approvals" },
          { id: "log", label: "Access log" },
        ]}
      />
      {tab === "mine" && (
        <TabPanel id="mine">
          <MyRequests />
        </TabPanel>
      )}
      {tab === "queue" && (
        <TabPanel id="queue">
          <Approvals />
        </TabPanel>
      )}
      {tab === "log" && (
        <TabPanel id="log">
          <AccessLog />
        </TabPanel>
      )}
    </div>
  );
}

function MyRequests() {
  const list = useGet<Mine[]>(`${BASE}/doc-access/mine`);
  const [owner, setOwner] = useState<Person | null>(null);
  const [category, setCategory] = useState("");
  const [reason, setReason] = useState("");
  const cats = useGet<Cat[]>(owner ? `${BASE}/doc-access/categories/${owner.id}` : null, [
    owner?.id,
  ]);
  const send = useAction(() => {
    setOwner(null);
    setCategory("");
    setReason("");
    list.reload();
  });
  const why = !owner
    ? "Choose whose file you need."
    : !category
      ? "Choose which kind of paper."
      : reason.trim().length < 15
        ? "Give a reason of at least 15 characters."
        : "";
  return (
    <>
      <Card title="Ask for access">
        <StaffPicker
          base={BASE}
          picked={owner?.id}
          onPick={(p) => {
            setOwner(p);
            setCategory("");
          }}
        />
        {owner && (
          <div className="mt-3 space-y-3">
            <p className="text-sm">
              File: <strong>{owner.name}</strong>
            </p>
            <Loaded q={cats} empty={<Empty>No confidential papers on this file.</Empty>}>
              {(rows) =>
                rows.length === 0 ? (
                  <Empty>No confidential papers on this file.</Empty>
                ) : (
                  <SelectField
                    label="Kind of paper"
                    value={category}
                    onChange={setCategory}
                    blank="Choose…"
                    options={rows.map((c) => ({ id: c.id, label: `${c.label} (${c.documents})` }))}
                  />
                )
              }
            </Loaded>
            <Field
              label="Why do you need to see it?"
              value={reason}
              onChange={setReason}
              area
              rows={3}
              max={600}
              hint="The reason is shown to the approver and kept with the access log."
            />
            <ActionButton
              busy={send.busy}
              disabled={!!why}
              why={why}
              onClick={() =>
                void send.run(
                  `${BASE}/doc-access/requests`,
                  "POST",
                  { ownerUserId: owner.id, category, reason },
                  "Request sent for a decision.",
                )
              }
            >
              Send request
            </ActionButton>
          </div>
        )}
        <Notice msg={send.msg} err={send.err} />
      </Card>
      <Loaded q={list} empty={<Empty>You have not asked for any papers.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>You have not asked for any papers.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id}>
                  <MineCard r={r} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function MineCard({ r }: { r: Mine }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title={`${r.categoryLabel} · ${r.owner}`}>
      <p className="text-sm">
        <ToneBadge
          text={words(r.status)}
          tone={tone(r.status === "active" ? "approved" : r.status)}
        />{" "}
        asked {when(r.createdAt)}
        {r.expiresAt && r.status === "active" ? ` · open until ${when(r.expiresAt)}` : ""}
      </p>
      <p className="mt-1 text-sm">{r.reason}</p>
      {r.decisionNote && (
        <p className="mt-1 text-sm text-ink/70">Decision note: {r.decisionNote}</p>
      )}
      {r.status === "active" && (
        <div className="mt-2">
          <ActionButton kind="plain" onClick={() => setOpen((v) => !v)}>
            {open ? "Hide papers" : "Show papers I can open"}
          </ActionButton>
        </div>
      )}
      {open && <Papers requestId={r.id} />}
    </Card>
  );
}

function Papers({ requestId }: { requestId: string }) {
  const docs = useGet<Doc[]>(`${BASE}/doc-access/requests/${requestId}/documents`, [requestId]);
  const [err, setErr] = useState("");
  const view = async (d: Doc) => {
    setErr("");
    try {
      const out = await apiFetch<{ fileUrl?: string }>(
        `${BASE}/doc-access/requests/${requestId}/open/${d.id}`,
        { method: "POST" },
      );
      if (out.fileUrl) window.open(out.fileUrl, "_blank", "noopener");
    } catch (e) {
      setErr((e as Error).message || "Could not open this paper.");
    }
  };
  return (
    <div className="mt-3">
      <Loaded q={docs} empty={<Empty>No papers under this grant.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No papers under this grant.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 border p-2 text-sm"
                >
                  <span>
                    {d.title}{" "}
                    <span className="text-xs text-ink/60">added {when(d.uploadedAt)}</span>
                  </span>
                  <ActionButton kind="plain" onClick={() => void view(d)}>
                    Open (logged)
                  </ActionButton>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Notice err={err} />
    </div>
  );
}

const STATUS = [
  { id: "pending", label: "Waiting" },
  { id: "active", label: "Open now" },
  { id: "declined", label: "Declined" },
  { id: "revoked", label: "Revoked" },
];

function Approvals() {
  const [status, setStatus] = useState("pending");
  const list = useGet<Queued[]>(`${BASE}/doc-access/queue?status=${status}`, [status]);
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {STATUS.map((s) => (
          <Chip key={s.id} on={status === s.id} onClick={() => setStatus(s.id)}>
            {s.label}
          </Chip>
        ))}
      </div>
      <Hint>
        Medical and disciplinary papers can only be approved by the Principal. You cannot decide a
        request for your own file or one you made yourself.
      </Hint>
      <Loaded q={list} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id}>
                  <QueueCard r={r} onDone={list.reload} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function QueueCard({ r, onDone }: { r: Queued; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [days, setDays] = useState("7");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  const n = Number(days);
  const okDays = Number.isInteger(n) && n >= 1 && n <= 30;
  return (
    <Card title={`${r.requester} wants ${r.categoryLabel.toLowerCase()} of ${r.owner}`}>
      <p className="text-sm">
        <ToneBadge
          text={words(r.status)}
          tone={tone(r.status === "active" ? "approved" : r.status)}
        />{" "}
        {when(r.createdAt)}
        {r.decidedBy ? ` · decided by ${r.decidedBy}` : ""}
      </p>
      <p className="mt-1 text-sm">{r.reason}</p>
      {r.status === "pending" && (
        <div className="mt-2 space-y-2">
          <Field
            label="Note to the requester"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
            hint="Needed when declining."
          />
          <Field
            label="Days of access"
            type="number"
            value={days}
            onChange={setDays}
            hint="1 to 30 days."
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton
              busy={act.busy}
              disabled={!okDays}
              why="Choose 1 to 30 days."
              onClick={() =>
                void act.run(
                  `${BASE}/doc-access/requests/${r.id}/decide`,
                  "POST",
                  { to: "approved", note, days: n },
                  "Approved.",
                )
              }
            >
              Approve
            </ActionButton>
            <ActionButton
              kind="warn"
              busy={act.busy}
              disabled={note.trim().length < 5}
              why="Say why you are declining."
              onClick={() =>
                void act.run(
                  `${BASE}/doc-access/requests/${r.id}/decide`,
                  "POST",
                  { to: "declined", note },
                  "Declined.",
                )
              }
            >
              Decline
            </ActionButton>
          </div>
        </div>
      )}
      {r.status === "active" && (
        <div className="mt-2 space-y-2">
          <Field
            label="Why is access being withdrawn?"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
          />
          <ActionButton
            kind="warn"
            busy={act.busy}
            disabled={note.trim().length < 5}
            why="Give a reason."
            onClick={() =>
              void act.run(
                `${BASE}/doc-access/requests/${r.id}/revoke`,
                "POST",
                { reason: note },
                "Access withdrawn.",
              )
            }
          >
            Withdraw access now
          </ActionButton>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}

function AccessLog() {
  const log = useGet<Log[]>(`${BASE}/doc-access/log`);
  return (
    <>
      <Banner tone="neutral" title="Every opening is listed here">
        Who opened which confidential paper, on whose file, and when.
      </Banner>
      <Loaded q={log} empty={<Empty>No confidential paper has been opened yet.</Empty>}>
        {(rows) => (
          <DataTable
            caption="Confidential paper openings"
            rows={rows}
            rowKey={(r) => r.id}
            empty="No confidential paper has been opened yet."
            initialSort={{ key: "at", dir: -1 }}
            columns={[
              { key: "at", head: "When", cell: (r) => when(r.at), sort: (r) => r.at },
              { key: "viewer", head: "Opened by", cell: (r) => r.viewer, sort: (r) => r.viewer },
              { key: "owner", head: "On whose file", cell: (r) => r.owner, sort: (r) => r.owner },
              { key: "doc", head: "Paper", cell: (r) => `${r.document} (${r.category})` },
            ]}
          />
        )}
      </Loaded>
    </>
  );
}
