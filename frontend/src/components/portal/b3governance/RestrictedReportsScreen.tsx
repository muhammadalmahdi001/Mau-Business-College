// B3 BRD-019 — restricted executive reports: file one, give named people time-limited access, and see every view and refusal.
// Routes called: GET /registry-b3-governance/restricted{,/classes,/:id/readers}, /people; POST /restricted, /restricted/:id/{open,grant,withdraw}, /restricted/grants/:id/revoke
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, NumberBox, SelectField } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-governance";
type Report = {
  id: string;
  title: string;
  classification: string;
  classLabel: string;
  summary: string;
  owner: string;
  mine: boolean;
  createdAt: string;
};
type Readers = {
  grants: {
    id: string;
    reader: string;
    reason: string;
    expiresAt: string;
    active: boolean;
    revokedAt: string | null;
  }[];
  views: { id: string; reader: string; role: string; action: string; at: string }[];
};

export default function RestrictedReportsScreen() {
  const [tab, setTab] = useState("library");
  const q = useGet<Report[]>(`${BASE}/restricted`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Restricted executive reports"
        intro="Sensitive reports that only named people may read. Access is time-limited and every opening, and every refusal, is logged for the owner."
      />
      <Tabs
        label="Restricted reports"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "library", label: "Reports I can read" },
          { id: "file", label: "File a report" },
        ]}
      />
      {tab === "library" && (
        <TabPanel id="library">
          <Library q={q} />
        </TabPanel>
      )}
      {tab === "file" && (
        <TabPanel id="file">
          <File
            onDone={() => {
              q.reload();
              setTab("library");
            }}
          />
        </TabPanel>
      )}
    </div>
  );
}

function Library({
  q,
}: {
  q: { data: Report[] | null; err: string; busy: boolean; reload: () => void };
}) {
  return (
    <Loaded q={q} empty={<Empty>No restricted report is open to you.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No restricted report is open to you.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id}>
                <ReportCard r={r} onDone={q.reload} />
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function ReportCard({ r, onDone }: { r: Report; onDone: () => void }) {
  const [err, setErr] = useState("");
  const [manage, setManage] = useState(false);
  const act = useAction(onDone);
  const open = async () => {
    setErr("");
    try {
      const out = await apiFetch<{ fileUrl: string }>(`${BASE}/restricted/${r.id}/open`, {
        method: "POST",
      });
      window.open(out.fileUrl, "_blank", "noopener");
    } catch (e) {
      setErr((e as Error).message || "Could not open the report.");
    }
  };
  return (
    <Card title={r.title}>
      <p className="text-sm">
        <ToneBadge
          text={r.classLabel}
          tone={r.classification === "restricted" ? "danger" : "warn"}
        />{" "}
        owner {r.owner} · filed {when(r.createdAt)}
      </p>
      <p className="mt-1 text-sm">{r.summary}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <ActionButton onClick={() => void open()}>Open (logged)</ActionButton>
        {r.mine && (
          <ActionButton kind="plain" onClick={() => setManage(!manage)}>
            {manage ? "Close" : "Who can read it"}
          </ActionButton>
        )}
        {r.mine && (
          <TwoStep
            label="Withdraw report"
            sure="Yes, withdraw"
            danger
            onYes={() =>
              void act.run(
                `${BASE}/restricted/${r.id}/withdraw`,
                "POST",
                undefined,
                "Withdrawn. All access has ended.",
              )
            }
          />
        )}
      </div>
      <Notice msg={act.msg} err={act.err || err} />
      {manage && <Manage id={r.id} restricted={r.classification === "restricted"} />}
    </Card>
  );
}

function Manage({ id, restricted }: { id: string; restricted: boolean }) {
  const q = useGet<Readers>(`${BASE}/restricted/${id}/readers`, [id]);
  const [who, setWho] = useState<Person | null>(null);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("14");
  const grant = useAction(() => {
    setWho(null);
    setReason("");
    q.reload();
  });
  const revoke = useAction(q.reload);
  const d = Number(days);
  const why = !who
    ? "Choose who may read it."
    : reason.trim().length < 10
      ? "Give a reason of at least 10 characters."
      : !Number.isInteger(d) || d < 1 || d > 90
        ? "Choose 1 to 90 days."
        : "";
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      {restricted ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">Give access {who ? `to ${who.name}` : ""}</p>
          <StaffPicker base={BASE} picked={who?.id} onPick={setWho} />
          <Field
            label="Why do they need it?"
            value={reason}
            onChange={setReason}
            area
            rows={2}
            max={500}
          />
          <div className="w-40">
            <NumberBox label="Days of access" value={days} onChange={setDays} min={1} max={90} />
          </div>
          <ActionButton
            busy={grant.busy}
            disabled={!!why}
            why={why}
            onClick={() =>
              void grant.run(
                `${BASE}/restricted/${id}/grant`,
                "POST",
                { userId: who?.id, reason, days: d },
                "Access given. They have been told.",
              )
            }
          >
            Give access
          </ActionButton>
          <Notice msg={grant.msg} err={grant.err} />
        </div>
      ) : (
        <Hint>Board-only reports are open to board members and executives by role.</Hint>
      )}
      <Loaded q={q}>
        {(r) => (
          <>
            <DataTable
              caption="Named readers"
              rows={r.grants}
              rowKey={(g) => g.id}
              empty="Nobody has been given access."
              columns={[
                { key: "n", head: "Reader", cell: (g) => g.reader },
                { key: "w", head: "Reason", cell: (g) => g.reason },
                { key: "e", head: "Until", cell: (g) => when(g.expiresAt) },
                {
                  key: "a",
                  head: "State",
                  cell: (g) => (
                    <ToneBadge
                      text={g.revokedAt ? "Withdrawn" : g.active ? "Active" : "Expired"}
                      tone={g.active ? "ok" : "neutral"}
                    />
                  ),
                },
                {
                  key: "x",
                  head: "",
                  cell: (g) =>
                    g.active ? (
                      <TwoStep
                        label="Withdraw"
                        sure="Yes"
                        danger
                        onYes={() =>
                          void revoke.run(
                            `${BASE}/restricted/grants/${g.id}/revoke`,
                            "POST",
                            undefined,
                            "Access withdrawn.",
                          )
                        }
                      />
                    ) : null,
                },
              ]}
            />
            <DataTable
              caption="Openings and refusals"
              rows={r.views}
              rowKey={(v) => v.id}
              empty="Nobody has opened it yet."
              columns={[
                { key: "t", head: "When", cell: (v) => when(v.at) },
                {
                  key: "r",
                  head: "Who",
                  cell: (v) => `${v.reader} (${words(v.role.toLowerCase())})`,
                },
                {
                  key: "a",
                  head: "Result",
                  cell: (v) => (
                    <ToneBadge
                      text={v.action === "view" ? "Opened" : "Refused"}
                      tone={v.action === "view" ? "ok" : "danger"}
                    />
                  ),
                },
              ]}
            />
          </>
        )}
      </Loaded>
      <Notice msg={revoke.msg} err={revoke.err} />
    </div>
  );
}

function File({ onDone }: { onDone: () => void }) {
  const classes = useGet<{ id: string; label: string }[]>(`${BASE}/restricted/classes`);
  const [title, setTitle] = useState("");
  const [cls, setCls] = useState("restricted");
  const [summary, setSummary] = useState("");
  const [url, setUrl] = useState("");
  const act = useAction(onDone);
  const why =
    title.trim().length < 5
      ? "Add a title."
      : summary.trim().length < 20
        ? "Describe the report in at least 20 characters."
        : !/^https?:\/\//i.test(url.trim())
          ? "The file link must start with http or https."
          : "";
  return (
    <Card title="File a restricted report">
      <Banner tone="warn" title="Keep the summary general">
        The summary is visible to everyone who can see the report in the list. Leave out names and
        sensitive details.
      </Banner>
      <div className="mt-3 space-y-3">
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <Loaded q={classes}>
          {(c) => <SelectField label="Who may read it" value={cls} onChange={setCls} options={c} />}
        </Loaded>
        <Field label="Summary" value={summary} onChange={setSummary} area rows={3} max={800} />
        <Field label="Link to the file" value={url} onChange={setUrl} max={400} />
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/restricted`,
              "POST",
              { title, classification: cls, summary, fileUrl: url },
              "Filed.",
            )
          }
        >
          File report
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
