// B12 — Service assurance. Routes: GET/POST /registry-b12/documents, /documents/:id/renew, /documents/sweep; GET /alerts; POST /alerts/:id/acknowledge, /alerts/escalate; GET /email; POST /email/test; GET /scanner; POST /scanner/test; GET/PUT /policy; GET /ticket-report; GET/PUT /lms-link
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, when, words } from "../ui51";
import { PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextBox } from "../b9/b9ui";
import { Stats, Tbl } from "../b10/b10ui";

const BASE = "/registry-b12";
type Doc = {
  id: string;
  title: string;
  kind: string;
  owner: string;
  expiresOn: string;
  daysLeft: number;
  status: string;
}[];
type Alert = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  deliveries: { to: string; channel: string; sent: boolean; reason?: string }[];
  acknowledgedAt: string | null;
  escalatedAt: string | null;
  createdAt: string;
}[];
type Policy = {
  export: { maxRows: number; dropColumns: string[] };
  stepUp: { requireForAll: boolean };
};
type Report = {
  days: number;
  total: number | null;
  minimumGroup: number;
  byCategory: Grp;
  byPriority: Grp;
  byStatus: Grp;
};
type Grp = { shown: Record<string, number>; hiddenGroups: number };
const tone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "current" || s === "renewed"
    ? "ok"
    : s === "due soon"
      ? "warn"
      : s === "expired"
        ? "danger"
        : "neutral";

function Documents() {
  const q = useGet<Doc>(`${BASE}/documents`);
  const dir = useGet<{ id: string; label: string }[]>(`${BASE}/people`);
  const act = useAction(() => q.reload());
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("");
  const [owner, setOwner] = useState("");
  const [on, setOn] = useState("");
  const [renew, setRenew] = useState<Record<string, string>>({});
  return (
    <div className="space-y-3">
      <Card title="Add a document to watch">
        <div className="space-y-3">
          <TextBox
            label="Document"
            value={title}
            onChange={setTitle}
            hint="For example: Fire safety certificate"
          />
          <TextBox
            label="Kind"
            value={kind}
            onChange={setKind}
            hint="Licence, certificate, insurance, contract…"
          />
          <SelectField
            label="Who must renew it"
            value={owner}
            onChange={setOwner}
            blank="Choose a person"
            options={(dir.data ?? []).map((p) => ({ id: p.id, label: p.label }))}
          />
          <TextBox label="Expires on" type="date" value={on} onChange={setOn} />
          <ActionButton
            onClick={() =>
              void act
                .run(
                  `${BASE}/documents`,
                  "POST",
                  { title, kind, ownerUserId: owner, expiresOn: on },
                  "Added. Reminders go out at 60, 30 and 7 days, and on the day.",
                )
                .then((ok) => ok && (setTitle(""), setKind(""), setOn("")))
            }
            disabled={title.trim().length < 3 || !kind.trim() || !owner || !on}
            why="Fill in every field."
            busy={act.busy}
          >
            Add document
          </ActionButton>
        </div>
      </Card>
      <ActionButton
        kind="plain"
        onClick={() => void act.run(`${BASE}/documents/sweep`, "POST", {}, "Reminders checked.")}
        busy={act.busy}
      >
        Send due reminders now
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(rows) => (
          <Tbl
            caption="Documents with expiry dates"
            empty="Nothing is being watched yet."
            rows={rows}
            cols={[
              {
                head: "Document",
                cell: (r) => (
                  <span>
                    {r.title}
                    <br />
                    <span className="text-xs text-ink/65">{r.kind}</span>
                  </span>
                ),
              },
              { head: "Owner", cell: (r) => r.owner },
              { head: "Expires", cell: (r) => day(r.expiresOn) },
              {
                head: "Status",
                cell: (r) => (
                  <Pill
                    text={`${words(r.status)}${r.status === "renewed" ? "" : r.daysLeft > 0 ? ` · ${r.daysLeft} days` : ""}`}
                    tone={tone(r.status)}
                  />
                ),
              },
              {
                head: "Renew",
                cell: (r) =>
                  r.status === "renewed" ? (
                    "—"
                  ) : (
                    <span className="flex items-end gap-2">
                      <TextBox
                        label={`New expiry for ${r.title}`}
                        type="date"
                        value={renew[r.id] ?? ""}
                        onChange={(v) => setRenew((s) => ({ ...s, [r.id]: v }))}
                      />
                      <ActionButton
                        kind="plain"
                        onClick={() =>
                          void act.run(
                            `${BASE}/documents/${r.id}/renew`,
                            "POST",
                            { expiresOn: renew[r.id] },
                            "Renewed.",
                          )
                        }
                        disabled={!renew[r.id]}
                        why="Pick the new date."
                        busy={act.busy}
                      >{`Renew ${r.title}`}</ActionButton>
                    </span>
                  ),
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
function Alerts() {
  const q = useGet<Alert>(`${BASE}/alerts`);
  const act = useAction(() => q.reload());
  return (
    <div className="space-y-3">
      <p className="text-sm">
        Critical alerts reach the responders by screen notice, e-mail and SMS whatever their
        notification settings say. If nobody confirms within 15 minutes the Principal is told.
      </p>
      <ActionButton
        kind="plain"
        onClick={() =>
          void act.run(`${BASE}/alerts/escalate`, "POST", {}, "Checked for unanswered alerts.")
        }
        busy={act.busy}
      >
        Check for unanswered alerts
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(rows) => (
          <Tbl
            caption="Critical alerts"
            empty="No critical alerts have been raised."
            rows={rows}
            cols={[
              { head: "When", cell: (r) => when(r.createdAt) },
              {
                head: "Alert",
                cell: (r) => (
                  <span>
                    <strong>{r.title}</strong>
                    <br />
                    <span className="text-xs">{r.detail}</span>
                  </span>
                ),
              },
              {
                head: "Delivered",
                cell: (r) =>
                  r.deliveries
                    .filter((d) => d.sent)
                    .map((d) => d.channel)
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .join(", ") || "No channel worked",
              },
              {
                head: "State",
                cell: (r) =>
                  r.acknowledgedAt ? (
                    <Pill text="Confirmed" tone="ok" />
                  ) : r.escalatedAt ? (
                    <Pill text="Escalated" tone="danger" />
                  ) : (
                    <Pill text="Waiting" tone="warn" />
                  ),
              },
              {
                head: "Action",
                cell: (r) =>
                  r.acknowledgedAt ? (
                    ""
                  ) : (
                    <ActionButton
                      kind="plain"
                      onClick={() =>
                        void act.run(`${BASE}/alerts/${r.id}/acknowledge`, "POST", {}, "Confirmed.")
                      }
                      busy={act.busy}
                    >{`Confirm ${r.title}`}</ActionButton>
                  ),
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
function Delivery() {
  const em = useGet<{
    configured: boolean;
    host: string | null;
    port: number | null;
    from: string | null;
  }>(`${BASE}/email`);
  const sc = useGet<{ configured: boolean }>(`${BASE}/scanner`);
  const [res, setRes] = useState("");
  const [busy, setBusy] = useState(false);
  const act = useAction();
  async function run(path: string, fmt: (j: any) => string) {
    setBusy(true);
    setRes("");
    try {
      const { apiFetch } = await import("../../../lib/api");
      setRes(fmt(await apiFetch<any>(path, { method: "POST", body: "{}" })));
    } catch (e) {
      setRes((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <Card title="E-mail">
        <Loaded q={em}>
          {(e) => (
            <div className="space-y-2">
              <Stats
                items={[
                  {
                    label: "Mail server",
                    value: e.configured ? `${e.host}:${e.port}` : "Not set up",
                    tone: e.configured ? "ok" : "danger",
                  },
                  { label: "Sent from", value: e.from ?? "—" },
                ]}
              />
              <ActionButton
                onClick={() =>
                  void run(`${BASE}/email/test`, (j) =>
                    j.sent
                      ? `Test message sent to ${j.to}. Check your inbox.`
                      : `Not sent: ${j.reason}`,
                  )
                }
                disabled={!e.configured}
                why="Set SMTP_HOST (and SMTP_USER, SMTP_PASS) on the server first."
                busy={busy}
              >
                Send me a test e-mail
              </ActionButton>
            </div>
          )}
        </Loaded>
      </Card>
      <Card title="Virus scanner">
        <Loaded q={sc}>
          {(s) => (
            <div className="space-y-2">
              <Stats
                items={[
                  {
                    label: "Scanner",
                    value: s.configured ? "Connected (ClamAV)" : "Not connected",
                    tone: s.configured ? "ok" : "warn",
                  },
                ]}
              />
              <p className="text-xs text-ink/65">
                Without a scanner, uploads are checked by the built-in signature list only.
              </p>
              <ActionButton
                onClick={() =>
                  void run(`${BASE}/scanner/test`, (j) =>
                    j.passed
                      ? `Scanner works: the test file was caught (${j.signature}) and a clean file passed.`
                      : `Scanner check FAILED: test file ${j.testFile}, clean file ${j.cleanFile}.`,
                  )
                }
                disabled={!s.configured}
                why="Set CLAMAV_HOST on the server first."
                busy={busy}
              >
                Test the scanner
              </ActionButton>
            </div>
          )}
        </Loaded>
      </Card>
      <p role="status" className="text-sm">
        {res}
      </p>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}
function Exports() {
  const q = useGet<Policy>(`${BASE}/policy`);
  const act = useAction(() => q.reload());
  const [rows, setRows] = useState<string | null>(null);
  const [cols, setCols] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(p) => {
        const r = rows ?? String(p.export.maxRows),
          c = cols ?? p.export.dropColumns.join(", ");
        return (
          <div className="space-y-3">
            <p className="text-sm">
              Every report download is cut to this many rows, and the columns below are always
              removed. Password hashes and secrets are always removed.
            </p>
            <TextBox
              label="Most rows in one download"
              value={r}
              onChange={setRows}
              hint="Between 1 and 50,000"
            />
            <TextBox
              label="Extra columns to remove"
              value={c}
              onChange={setCols}
              hint="Separate with commas, for example nationalId, phone"
            />
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/policy`,
                  "PUT",
                  {
                    maxRows: Number(r),
                    dropColumns: c
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                    requireForAll: p.stepUp.requireForAll,
                  },
                  "Saved. It applies to the next download.",
                )
              }
              disabled={!(Number(r) >= 1 && Number(r) <= 50000)}
              why="Enter a number from 1 to 50,000."
              busy={act.busy}
            >
              Save export limits
            </ActionButton>
            <Notice msg={act.msg} err={act.err} />
          </div>
        );
      }}
    </Loaded>
  );
}
function GroupTable({ title, g }: { title: string; g: Grp }) {
  const rows = Object.entries(g.shown);
  return (
    <div>
      <Tbl
        caption={title}
        empty="Too few tickets to show."
        rows={rows}
        cols={[
          { head: title, cell: (r) => words(r[0]) },
          { head: "Tickets", cell: (r) => r[1] },
        ]}
      />
      {g.hiddenGroups > 0 && (
        <p className="text-xs text-ink/65">
          {g.hiddenGroups} small group(s) hidden so no individual can be identified.
        </p>
      )}
    </div>
  );
}
function Tickets() {
  const [days, setDays] = useState("90");
  const q = useGet<Report>(`${BASE}/ticket-report?days=${encodeURIComponent(days)}`);
  return (
    <div className="space-y-3">
      <SelectField
        label="Period"
        value={days}
        onChange={setDays}
        options={[
          { id: "30", label: "Last 30 days" },
          { id: "90", label: "Last 90 days" },
          { id: "365", label: "Last year" },
        ]}
      />
      <Loaded q={q}>
        {(r) => (
          <div className="space-y-3">
            <Stats
              items={[
                { label: "Tickets", value: r.total ?? `Fewer than ${r.minimumGroup}` },
                { label: "Smallest group shown", value: r.minimumGroup },
              ]}
            />
            <GroupTable title="Category" g={r.byCategory} />
            <GroupTable title="Priority" g={r.byPriority} />
            <GroupTable title="Status" g={r.byStatus} />
          </div>
        )}
      </Loaded>
    </div>
  );
}
function Lms() {
  const q = useGet<{ configured: boolean; url: string | null }>(`${BASE}/lms-link`);
  const act = useAction(() => q.reload());
  const [u, setU] = useState("");
  return (
    <Loaded q={q}>
      {(l) => (
        <div className="space-y-3">
          <p className="text-sm">
            Trainers get a one-minute, single-use link to the LMS from their desk. Current address:{" "}
            <strong>{l.url ?? "not set"}</strong>
          </p>
          <TextBox label="LMS address" value={u} onChange={setU} hint="https://…" />
          <ActionButton
            onClick={() => void act.run(`${BASE}/lms-link`, "PUT", { url: u }, "Saved.")}
            disabled={!u.trim()}
            why="Enter the address."
            busy={act.busy}
          >
            Save LMS address
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </Loaded>
  );
}
export default function ServiceAssuranceScreen() {
  const [tab, setTab] = useState("docs");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Service assurance"
        intro="Document expiry, critical alerts, delivery checks, export limits, ticket reporting and the LMS link."
      />
      <Tabs
        label="Service assurance"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "docs", label: "Document expiry" },
          { id: "alerts", label: "Critical alerts" },
          { id: "delivery", label: "E-mail and scanner" },
          { id: "exports", label: "Export limits" },
          { id: "tickets", label: "Ticket report" },
          { id: "lms", label: "LMS link" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "docs" ? (
          <Documents />
        ) : tab === "alerts" ? (
          <Alerts />
        ) : tab === "delivery" ? (
          <Delivery />
        ) : tab === "exports" ? (
          <Exports />
        ) : tab === "tickets" ? (
          <Tickets />
        ) : (
          <Lms />
        )}
      </TabPanel>
    </div>
  );
}
