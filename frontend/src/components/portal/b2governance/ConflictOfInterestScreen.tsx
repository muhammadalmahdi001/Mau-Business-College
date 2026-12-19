// B2 BRD-012 — declare a conflict of interest (yours) and review declarations (chair / auditor).
// Routes called: GET /registry-b2-governance/coi/mine, POST /coi, GET /coi/register, POST /coi/:id/review, GET /meeting-options
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day } from "../ui51";
import { Card, Check, Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type Mine = {
  annualDone: boolean;
  declarations: {
    id: string;
    scope: string;
    meeting: string | null;
    hasInterest: boolean;
    entityName: string | null;
    nature: string | null;
    status: string;
    managementPlan: string | null;
    declaredAt: string;
  }[];
};
type Reg = {
  id: string;
  who: string;
  scope: string;
  meeting: string | null;
  entityName: string | null;
  nature: string | null;
  detail: string | null;
  status: string;
  managementPlan: string | null;
  reviewedBy: string;
  declaredAt: string;
};
type Meeting = { id: string; title: string; committee: string; scheduledAt: string };

export default function ConflictOfInterestScreen() {
  const [tab, setTab] = useState("mine");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Conflicts of interest"
        intro="Declare every interest that could affect how you decide, once a year and again for any meeting where it applies. Declaring does not count against you; failing to declare does."
      />
      <Tabs
        tabs={[
          { id: "mine", label: "My declarations" },
          { id: "register", label: "Register (reviewers)" },
        ]}
        value={tab}
        onChange={setTab}
        label="Conflicts of interest"
      />
      {tab === "mine" ? <Mine /> : <Register />}
    </div>
  );
}

function Mine() {
  const q = useGet<Mine>(`${BASE}/coi/mine`);
  const meetings = useGet<Meeting[]>(`${BASE}/meeting-options`);
  const [scope, setScope] = useState("annual");
  const [meetingId, setMeetingId] = useState("");
  const [has, setHas] = useState(false);
  const [entity, setEntity] = useState("");
  const [nature, setNature] = useState("");
  const [detail, setDetail] = useState("");
  const act = useAction(() => {
    setEntity("");
    setNature("");
    setDetail("");
    setHas(false);
    q.reload();
  });
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {(d) =>
          !d.annualDone ? (
            <Banner tone="warn" title="You have not made your annual declaration this year">
              Make it below. If you have no interests, tick nothing and send it.
            </Banner>
          ) : (
            <Banner tone="ok" title="Your annual declaration is on file" />
          )
        }
      </Loaded>
      <Card title="Make a declaration">
        <div className="space-y-2">
          <label className="block text-sm font-medium">
            What is this for?
            <select
              className="input mt-1 block"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="annual">My annual declaration</option>
              <option value="meeting">A particular meeting</option>
            </select>
          </label>
          {scope === "meeting" && (
            <label className="block text-sm font-medium">
              Meeting
              <select
                className="input mt-1 block"
                value={meetingId}
                onChange={(e) => setMeetingId(e.target.value)}
              >
                <option value="">Choose</option>
                {meetings.data?.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({day(m.scheduledAt)})
                  </option>
                ))}
              </select>
            </label>
          )}
          <Check label="I have an interest to declare" checked={has} onChange={setHas} />
          {has && (
            <>
              <Field label="Organisation or person" value={entity} onChange={setEntity} max={160} />
              <Field
                label="Nature of the interest"
                value={nature}
                onChange={setNature}
                max={200}
                hint="For example: shareholder, family member, supplier, employee."
              />
              <Field
                label="More detail (optional)"
                value={detail}
                onChange={setDetail}
                area
                rows={2}
                max={1500}
              />
            </>
          )}
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/coi`,
                "POST",
                {
                  scope,
                  meetingId: scope === "meeting" ? meetingId || null : null,
                  hasInterest: has,
                  entityName: entity || undefined,
                  nature: nature || undefined,
                  detail: detail || undefined,
                },
                has
                  ? "Declared. A reviewer will decide how it is managed."
                  : "Declaration recorded.",
              )
            }
          >
            Send declaration
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={q}>
        {(d) =>
          d.declarations.length === 0 ? (
            <Empty>You have not declared anything yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {d.declarations.map((x) => (
                <li key={x.id} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {x.scope === "annual" ? "Annual declaration" : (x.meeting ?? "Meeting")} ·{" "}
                    {day(x.declaredAt)}{" "}
                    <ToneBadge
                      text={x.hasInterest ? x.status : "no interest"}
                      tone={x.status === "declared" ? "warn" : "ok"}
                    />
                  </p>
                  {x.hasInterest && (
                    <p>
                      {x.entityName} ({x.nature})
                    </p>
                  )}
                  {x.managementPlan && (
                    <p className="text-xs text-ink/70">Plan: {x.managementPlan}</p>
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

function Register() {
  const q = useGet<Reg[]>(`${BASE}/coi/register`);
  const [plan, setPlan] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  return (
    <div className="space-y-3">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>No conflicts have been declared.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No conflicts have been declared.</Empty>
          ) : (
            rows.map((r) => (
              <Card
                key={r.id}
                title={`${r.who} · ${r.entityName}`}
                action={
                  <ToneBadge text={r.status} tone={r.status === "declared" ? "warn" : "ok"} />
                }
              >
                <p className="text-sm">
                  {r.nature} · {r.scope === "annual" ? "annual" : r.meeting} · declared{" "}
                  {day(r.declaredAt)}
                </p>
                {r.detail && <p className="text-sm text-ink/75">{r.detail}</p>}
                {r.managementPlan && (
                  <p className="text-xs">
                    Plan: {r.managementPlan}
                    {r.reviewedBy ? ` (${r.reviewedBy})` : ""}
                  </p>
                )}
                {r.status === "declared" && (
                  <div className="mt-2 space-y-2">
                    <Field
                      label="How will it be managed? (for example: leaves the room for item 4)"
                      value={plan[r.id] ?? ""}
                      onChange={(v) => setPlan({ ...plan, [r.id]: v })}
                      max={1000}
                    />
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={act.busy || (plan[r.id] ?? "").trim().length < 10}
                        className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/coi/${r.id}/review`,
                            "POST",
                            { cleared: false, plan: plan[r.id] },
                            "Management plan recorded.",
                          )
                        }
                      >
                        Record the plan
                      </button>
                      <button
                        type="button"
                        disabled={act.busy}
                        className="min-h-[44px] border border-navy px-4 text-navy"
                        onClick={() =>
                          void act.run(
                            `${BASE}/coi/${r.id}/review`,
                            "POST",
                            { cleared: true, plan: plan[r.id] ?? "" },
                            "Cleared: no action needed.",
                          )
                        }
                      >
                        No action needed
                      </button>
                    </div>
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
