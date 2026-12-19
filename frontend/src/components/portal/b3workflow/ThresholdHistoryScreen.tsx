// B3 DIR-026 / DIR-027 — who changed approval thresholds, what moved, and who was refused by the capability check.
// Routes called: GET /registry-b3-workflow/thresholds/{workflows,history,denials}
import { useState } from "react";
import { Loaded, TabPanel, Tabs, useGet, when, words } from "../ui51";
import { Card, Chip } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { SelectField, type Opt } from "../b3shared";

const BASE = "/registry-b3-workflow";
type Workflow = { id: string; name: string; version: number; unit: string | null };
type Change = { order: number; name: string; kind: string; from: string; to: string };
type Entry = {
  id: string;
  workflow: string;
  fromVersion: number;
  toVersion: number;
  changedBy: string;
  changeNote: string;
  at: string;
  changes: Change[];
  warning: string | null;
};
type Denial = {
  id: string;
  capability: string;
  label: string;
  who: string;
  role: string;
  at: string;
};

const TABS = [
  { id: "changes", label: "Threshold changes" },
  { id: "refused", label: "Refused attempts" },
];
const WINDOWS: { id: string; label: string }[] = [
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
  { id: "365", label: "1 year" },
];

export default function ThresholdHistoryScreen() {
  const [tab, setTab] = useState("changes");
  const [wf, setWf] = useState("");
  const [days, setDays] = useState("90");
  const workflows = useGet<Workflow[]>(`${BASE}/thresholds/workflows`);
  const history = useGet<Entry[]>(
    `${BASE}/thresholds/history?days=${days}${wf ? `&definitionId=${encodeURIComponent(wf)}` : ""}`,
    [days, wf],
  );
  const denials = useGet<Denial[]>(`${BASE}/thresholds/denials?days=${days}`, [days]);
  const options: Opt[] = (workflows.data ?? []).map((w) => ({
    id: w.id,
    label: `${w.name} (version ${w.version})`,
  }));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Approval threshold history"
        intro="Every change to the amount bands of an approval workflow, who made it, and which attempts the Principal-versus-Deputy permission check refused."
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[16rem]">
          <SelectField
            label="Workflow"
            value={wf}
            onChange={setWf}
            options={options}
            blank="All workflows"
          />
        </div>
        <div className="flex gap-2" role="group" aria-label="Period">
          {WINDOWS.map((w) => (
            <Chip key={w.id} on={days === w.id} onClick={() => setDays(w.id)}>
              {w.label}
            </Chip>
          ))}
        </div>
      </div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Threshold history" />
      {tab === "changes" && (
        <TabPanel id="changes">
          <Loaded q={history} empty={<Empty>No threshold changes in this period.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No threshold changes in this period.</Empty>
              ) : (
                <ul className="space-y-3">
                  {rows.map((e) => (
                    <li key={e.id}>
                      <Card title={`${e.workflow}: version ${e.fromVersion} to ${e.toVersion}`}>
                        <p className="text-sm text-ink/75">
                          {e.changedBy} · {when(e.at)}
                        </p>
                        <p className="mt-1 text-sm">Why: {e.changeNote}</p>
                        {e.warning && (
                          <div className="mt-2">
                            <Banner tone="warn" title="Check this change">
                              {e.warning}
                            </Banner>
                          </div>
                        )}
                        {e.changes.length === 0 ? (
                          <Hint>Only stage details changed; no amount bands moved.</Hint>
                        ) : (
                          <ul className="mt-2 divide-y divide-line text-sm">
                            {e.changes.map((c) => (
                              <li key={`${e.id}-${c.order}`} className="py-2">
                                <p className="font-medium">
                                  Stage {c.order}: {c.name}{" "}
                                  <ToneBadge
                                    text={words(c.kind)}
                                    tone={c.kind === "removed" ? "danger" : "warn"}
                                  />
                                </p>
                                <p className="text-ink/75">
                                  {c.from} → {c.to}
                                </p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </Card>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </TabPanel>
      )}
      {tab === "refused" && (
        <TabPanel id="refused">
          <Loaded q={denials} empty={<Empty>Nobody has been refused in this period.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>Nobody has been refused in this period.</Empty>
              ) : (
                <ul className="divide-y divide-line border border-line bg-white text-sm">
                  {rows.map((d) => (
                    <li key={d.id} className="p-3">
                      <p className="font-medium">
                        {d.who} <span className="font-normal text-ink/65">({words(d.role)})</span>
                      </p>
                      <p>Tried to: {d.label.toLowerCase()}</p>
                      <p className="text-xs text-ink/60">{when(d.at)}</p>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </TabPanel>
      )}
    </div>
  );
}
