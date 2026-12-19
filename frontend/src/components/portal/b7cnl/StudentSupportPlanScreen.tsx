// Routes called: GET /registry-b7-cnl/support-plans/mine; POST /support-plans/:id/agree
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card } from "../ui56";
import { Banner, Empty, PageHeader } from "../ui57";
import { ActionButton } from "../b3shared";
import { Ticks, useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-cnl";
type Mine = {
  shareRoles: { id: string; label: string }[];
  plan: {
    id: string;
    code: string;
    status: string;
    counsellor: string;
    startsOn: string;
    reviewOn: string;
    goals: { id: string; goal: string; measure: string; targetDate: string; state: string }[];
    adjustments: { id: string; area: string; arrangement: string; shareWith: string[] }[];
    agreed: boolean;
    consentRoles: string[];
  } | null;
};

export default function StudentSupportPlanScreen() {
  const q = useGet<Mine>(`${BASE}/support-plans/mine`);
  const act = useDo(q.reload);
  const [roles, setRoles] = useState<string[] | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title="My support plan"
        intro="A plan agreed with your counsellor. Nothing in it is shared with staff until you agree."
      />
      <Loaded q={q}>
        {(d) => {
          const p = d.plan;
          if (!p) return <Empty>You do not have a support plan waiting.</Empty>;
          const wanted = Array.from(new Set(p.adjustments.flatMap((a) => a.shareWith)));
          const chosen = roles ?? (p.agreed ? p.consentRoles : wanted);
          const name = (id: string) => d.shareRoles.find((r) => r.id === id)?.label ?? id;
          return (
            <div className="space-y-4">
              {act.view}
              <Card title={`${p.code} with ${p.counsellor}`}>
                <p className="text-sm">
                  {day(p.startsOn)} to {day(p.reviewOn)}{" "}
                  <Status
                    s={p.agreed ? "approved" : "pending"}
                    text={p.agreed ? "You agreed" : "Waiting for you"}
                  />
                </p>
                <h4 className="mt-3 text-sm font-semibold">Goals</h4>
                <ul className="list-disc pl-5 text-sm">
                  {p.goals.map((g) => (
                    <li key={g.id}>
                      {g.goal} — measured by {g.measure}, by {day(g.targetDate)}{" "}
                      <Status s={g.state} />
                    </li>
                  ))}
                </ul>
              </Card>
              {p.adjustments.length > 0 && (
                <Card title="Adjustments for staff to make">
                  <ul className="space-y-2 text-sm">
                    {p.adjustments.map((a) => (
                      <li key={a.id} className="border border-line p-2">
                        {a.arrangement}
                        <span className="block text-xs text-ink/70">
                          {a.shareWith.length
                            ? `Would be shared with: ${a.shareWith.map(name).join(", ")}`
                            : "Not shared with anyone"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {wanted.length > 0 && (
                <Card title="Who may see the adjustments">
                  <Banner tone="neutral" title="Your choice">
                    Staff in the roles you tick will see only the adjustments, never your reasons.
                    You can change this later by saying you want to talk about the plan.
                  </Banner>
                  <div className="mt-3">
                    <Ticks
                      label="Share with"
                      options={d.shareRoles.filter((r) => wanted.includes(r.id))}
                      value={chosen}
                      onChange={setRoles}
                    />
                  </div>
                </Card>
              )}
              <div className="flex flex-wrap items-start gap-3">
                <ActionButton
                  busy={act.busy}
                  disabled={wanted.some((w) => !chosen.includes(w))}
                  why="Each adjustment is shared with a role. Tick every role, or ask your counsellor to change the plan."
                  onClick={() =>
                    void act.run(
                      `${BASE}/support-plans/${p.id}/agree`,
                      "POST",
                      { agreed: true, roles: chosen },
                      "Thank you. The plan is active.",
                    )
                  }
                >
                  {p.agreed ? "Update my agreement" : "I agree to this plan"}
                </ActionButton>
                <ActionButton
                  kind="warn"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/support-plans/${p.id}/agree`,
                      "POST",
                      { agreed: false, roles: [] },
                      "Your counsellor will contact you to talk about the plan.",
                    )
                  }
                >
                  I want to talk about this first
                </ActionButton>
              </div>
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
