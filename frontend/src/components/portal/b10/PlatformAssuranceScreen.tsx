// B10 — Platform assurance. Routes: GET /registry-b10-platform/controls, /conflicts, /alert-rules, /alert-events, /drift, /freshness; POST /alert-rules, /alert-rules/:id/toggle, /alert-rules/sweep, /drift/baseline, /drift/baseline/:id/approve
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, when, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton } from "../b3shared";
import { Pill, TextBox } from "../b9/b9ui";
import { Stats, Tbl } from "./b10ui";

const BASE = "/registry-b10-platform";
const tone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "ok" || s === "fresh"
    ? "ok"
    : s === "warn" || s === "medium"
      ? "warn"
      : s === "fail" || s === "stale" || s === "high"
        ? "danger"
        : "neutral";
type Ctl = {
  generatedAt: string;
  score: number;
  controls: { key: string; label: string; status: string; metric: string; detail: string }[];
};
type Conf = {
  checked: { permissions: number; grants: number };
  rows: { kind: string; severity: string; subject: string; detail: string }[];
};
type Rule = {
  id: string;
  name: string;
  actionPrefix: string;
  notifyRoles: string[];
  active: boolean;
}[];
type Ev = {
  id: string;
  rule: string;
  action: string;
  actor: string;
  notified: number;
  at: string;
}[];
type Drift = {
  baseline: { id: string; approvedAt: string; items: number; note: string } | null;
  pending: { id: string; items: number; note: string } | null;
  currentItems: number;
  drift: { key: string; change: string }[];
};
type Fresh = {
  generatedAt: string;
  rows: {
    key: string;
    label: string;
    latest: string | null;
    ageHours: number | null;
    staleAfterHours: number;
    count: number;
    status: string;
  }[];
};
const ROLE_CHOICES = ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ICT_ADMIN", "AUDITOR"];

function Controls() {
  const q = useGet<Ctl>(`${BASE}/controls`);
  return (
    <Loaded q={q}>
      {(c) => (
        <div className="space-y-3">
          <Stats
            items={[
              {
                label: "Controls in order",
                value: `${c.score}%`,
                tone: c.score >= 80 ? "ok" : c.score >= 50 ? "warn" : "danger",
              },
              { label: "Checked", value: when(c.generatedAt) },
            ]}
          />
          <Tbl
            caption="Data protection controls"
            empty="No controls."
            rows={c.controls}
            cols={[
              { head: "Control", cell: (r) => r.label },
              {
                head: "Status",
                cell: (r) => (
                  <Pill
                    text={
                      r.status === "ok"
                        ? "In order"
                        : r.status === "warn"
                          ? "Needs attention"
                          : "Failing"
                    }
                    tone={tone(r.status)}
                  />
                ),
              },
              { head: "Reading", cell: (r) => r.metric },
              { head: "What to do", cell: (r) => r.detail },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}
function Conflicts() {
  const q = useGet<Conf>(`${BASE}/conflicts`);
  return (
    <Loaded q={q}>
      {(c) => (
        <div className="space-y-3">
          <Stats
            items={[
              { label: "Permission rows checked", value: c.checked.permissions },
              { label: "Access grants checked", value: c.checked.grants },
              {
                label: "Conflicts found",
                value: c.rows.length,
                tone: c.rows.length ? "danger" : "ok",
              },
            ]}
          />
          <Tbl
            caption="Permission conflicts"
            empty="No conflicting permissions found."
            rows={c.rows}
            cols={[
              {
                head: "Severity",
                cell: (r) => <Pill text={words(r.severity)} tone={tone(r.severity)} />,
              },
              { head: "Kind", cell: (r) => words(r.kind) },
              { head: "Who or what", cell: (r) => r.subject },
              { head: "Problem", cell: (r) => r.detail },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}
function Alerts() {
  const rules = useGet<Rule>(`${BASE}/alert-rules`);
  const ev = useGet<Ev>(`${BASE}/alert-events`);
  const [name, setName] = useState("");
  const [prefix, setPrefix] = useState("");
  const [roles, setRoles] = useState<string[]>(["SUPER_ADMIN", "PRINCIPAL"]);
  const act = useAction(() => {
    rules.reload();
    ev.reload();
  });
  return (
    <div className="space-y-3">
      <Card title="Add an alert rule">
        <div className="space-y-3">
          <TextBox label="Rule name" value={name} onChange={setName} />
          <TextBox
            label="Watch actions that start with"
            value={prefix}
            onChange={setPrefix}
            hint="For example ACL or b10.dpo"
          />
          <fieldset className="text-sm">
            <legend className="font-medium">Tell these roles</legend>
            <div className="flex flex-wrap gap-3">
              {ROLE_CHOICES.map((r) => (
                <label key={r}>
                  <input
                    type="checkbox"
                    checked={roles.includes(r)}
                    onChange={(e) =>
                      setRoles((a) => (e.target.checked ? [...a, r] : a.filter((x) => x !== r)))
                    }
                  />{" "}
                  {words(r)}
                </label>
              ))}
            </div>
          </fieldset>
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/alert-rules`,
                "POST",
                { name, actionPrefix: prefix, notifyRoles: roles },
                "Rule added.",
              )
            }
            disabled={name.trim().length < 3 || prefix.trim().length < 3 || !roles.length}
            why="Name it, say what to watch and who to tell."
            busy={act.busy}
          >
            Add rule
          </ActionButton>
        </div>
      </Card>
      <Loaded q={rules}>
        {(rs) =>
          rs.length === 0 ? (
            <Empty>No rules yet.</Empty>
          ) : (
            <ul className="space-y-1">
              {rs.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                >
                  <span>
                    <strong>{r.name}</strong> · actions starting “{r.actionPrefix}” →{" "}
                    {r.notifyRoles.map(words).join(", ")}{" "}
                    <Pill text={r.active ? "On" : "Off"} tone={r.active ? "ok" : "neutral"} />
                  </span>
                  <ActionButton
                    kind="plain"
                    onClick={() =>
                      void act.run(
                        `${BASE}/alert-rules/${r.id}/toggle`,
                        "POST",
                        { active: !r.active },
                        r.active ? "Rule switched off." : "Rule switched on.",
                      )
                    }
                    busy={act.busy}
                  >
                    {r.active ? `Switch off ${r.name}` : `Switch on ${r.name}`}
                  </ActionButton>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <ActionButton
        onClick={() => void act.run(`${BASE}/alert-rules/sweep`, "POST", {}, "Check finished.")}
        busy={act.busy}
      >
        Check recent activity now
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
      <h3 className="text-sm font-semibold">Alerts raised</h3>
      <Loaded q={ev}>
        {(e) => (
          <Tbl
            caption="Alerts raised"
            empty="No alerts raised yet."
            rows={e}
            cols={[
              { head: "When", cell: (r) => when(r.at) },
              { head: "Rule", cell: (r) => r.rule },
              { head: "Action", cell: (r) => r.action },
              { head: "Done by", cell: (r) => r.actor },
              { head: "People told", cell: (r) => r.notified },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
function DriftTab() {
  const q = useGet<Drift>(`${BASE}/drift`);
  const [note, setNote] = useState("");
  const act = useAction(() => q.reload());
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          <Stats
            items={[
              { label: "Settings tracked now", value: d.currentItems },
              {
                label: "Approved baseline",
                value: d.baseline ? `${d.baseline.items} items` : "None",
              },
              {
                label: "Drifted items",
                value: d.drift.length,
                tone: d.drift.length ? "danger" : "ok",
              },
            ]}
          />
          {d.baseline ? (
            <p className="text-sm">
              Baseline approved {when(d.baseline.approvedAt)}: {d.baseline.note}
            </p>
          ) : (
            <Notice err="No approved baseline yet, so drift cannot be measured." />
          )}
          <Tbl
            caption="Configuration drift"
            empty={
              d.baseline
                ? "Nothing has changed since the approved baseline."
                : "Capture and approve a baseline first."
            }
            rows={d.drift}
            cols={[
              { head: "Setting", cell: (r) => r.key },
              {
                head: "Change",
                cell: (r) => (
                  <Pill text={words(r.change)} tone={r.change === "changed" ? "warn" : "danger"} />
                ),
              },
            ]}
          />
          <p className="text-xs text-ink/65">
            Only fingerprints are compared, so secret values are never shown here.
          </p>
          <Card title="Baseline">
            <div className="space-y-3">
              <TextBox label="Why this is the right baseline" value={note} onChange={setNote} />
              <ActionButton
                onClick={() =>
                  void act.run(
                    `${BASE}/drift/baseline`,
                    "POST",
                    { note },
                    "Captured. A second person must approve it.",
                  )
                }
                disabled={note.trim().length < 5}
                why="Say why."
                busy={act.busy}
              >
                Capture current settings as baseline
              </ActionButton>
              {d.pending && (
                <p className="text-sm">
                  A captured baseline ({d.pending.items} items — {d.pending.note}) waits for
                  approval.{" "}
                  <ActionButton
                    onClick={() =>
                      void act.run(
                        `${BASE}/drift/baseline/${d.pending!.id}/approve`,
                        "POST",
                        {},
                        "Baseline approved.",
                      )
                    }
                    busy={act.busy}
                  >
                    Approve baseline
                  </ActionButton>
                </p>
              )}
              <Notice msg={act.msg} err={act.err} />
            </div>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
function FreshTab() {
  const q = useGet<Fresh>(`${BASE}/freshness`);
  return (
    <Loaded q={q}>
      {(f) => (
        <div className="space-y-3">
          <p className="text-sm">
            Checked {when(f.generatedAt)}. A dataset is stale when its newest record is older than
            its limit.
          </p>
          <Tbl
            caption="Data freshness"
            empty="No datasets."
            rows={f.rows}
            cols={[
              { head: "Data", cell: (r) => r.label },
              {
                head: "Status",
                cell: (r) => (
                  <Pill
                    text={
                      r.status === "fresh" ? "Fresh" : r.status === "stale" ? "Stale" : "No data"
                    }
                    tone={tone(r.status)}
                  />
                ),
              },
              { head: "Newest record", cell: (r) => (r.latest ? when(r.latest) : "—") },
              {
                head: "Age",
                cell: (r) =>
                  r.ageHours === null
                    ? "—"
                    : r.ageHours < 48
                      ? `${r.ageHours} hours`
                      : `${Math.floor(r.ageHours / 24)} days`,
              },
              { head: "Stale after", cell: (r) => `${r.staleAfterHours} hours` },
              { head: "Records", cell: (r) => r.count },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}

export default function PlatformAssuranceScreen() {
  const [tab, setTab] = useState("controls");
  const tabs = [
    { id: "controls", label: "Data protection controls" },
    { id: "conflicts", label: "Permission conflicts" },
    { id: "alerts", label: "Privileged-action alerts" },
    { id: "drift", label: "Configuration drift" },
    { id: "fresh", label: "Data freshness" },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Platform assurance"
        intro="Live checks on data protection, permissions, privileged actions, configuration and how current the data is."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Platform assurance sections" />
      <TabPanel id={tab}>
        {tab === "controls" && <Controls />}
        {tab === "conflicts" && <Conflicts />}
        {tab === "alerts" && <Alerts />}
        {tab === "drift" && <DriftTab />}
        {tab === "fresh" && <FreshTab />}
      </TabPanel>
    </div>
  );
}
