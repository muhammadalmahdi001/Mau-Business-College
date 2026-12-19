// B2 HR desk — start page: file health, contracts needing attention, who is leaving, with links to every HR screen.
// Routes called: GET /registry-b2-hr/contracts/expiring, GET /registry-b2-hr/offboarding, GET /registry-b2-hr/departments/roster, GET /registry-b2-hr/files/health
import { Link } from "react-router-dom";
import { Loaded, useGet, day } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { FileHealthStrip } from "./HrPersonnelFileScreen";

const BASE = "/registry-b2-hr";
const DESKS = [
  { to: "/admin/hr-recruitment", label: "Recruitment" },
  { to: "/admin/hr-personnel", label: "Personnel files" },
  { to: "/admin/hr-contracts", label: "Contracts and renewals" },
  { to: "/admin/hr-leave-desk", label: "Leave desk" },
  { to: "/admin/hr-attendance-desk", label: "Staff attendance" },
  { to: "/admin/hr-appraisal-desk", label: "Appraisals" },
  { to: "/admin/hr-offboarding", label: "Offboarding" },
  { to: "/admin/hr-grievances", label: "Grievances" },
  { to: "/admin/hr-roster", label: "Department roster" },
  { to: "/admin/hr-workforce", label: "Workforce picture" },
];
type Exp = {
  id: string;
  who: string;
  type: string;
  endDate: string | null;
  state: string;
  daysLeft: number | null;
};
type Off = { userId: string; who: string; lastDay: string; blockers: string[] };

export default function HrHubScreen() {
  const exp = useGet<Exp[]>(`${BASE}/contracts/expiring`);
  const off = useGet<Off[]>(`${BASE}/offboarding`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="HR desk"
        intro="What needs attention today, and a way into every HR screen."
      />
      <nav aria-label="HR screens" className="flex flex-wrap gap-2">
        {DESKS.map((d) => (
          <Link
            key={d.to}
            to={d.to}
            className="min-h-[44px] border border-line bg-white px-3 py-2 text-sm underline"
          >
            {d.label}
          </Link>
        ))}
      </nav>
      <FileHealthStrip />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Contracts ending soon">
          <Loaded q={exp} empty={<Empty>None.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No contracts are close to ending.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {rows.slice(0, 8).map((c) => (
                    <li key={c.id} className="py-2">
                      {c.who} · {c.type.replace("_", " ")} ·{" "}
                      {c.state === "expired" ? "past end date" : `${c.daysLeft} days left`} (
                      {c.endDate ? day(c.endDate) : ""})
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card title="Leavers">
          <Loaded q={off} empty={<Empty>None.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>Nobody is leaving.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {rows.slice(0, 8).map((o) => (
                    <li key={o.userId} className="py-2">
                      {o.who} · last day {day(o.lastDay)}
                      {o.blockers.length
                        ? ` · ${o.blockers.length} blocker${o.blockers.length === 1 ? "" : "s"}`
                        : " · ready"}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </div>
      <FigureRow>
        <Figure label="Open leavers" value={off.data?.length ?? "—"} />
        <Figure
          label="Contracts needing attention"
          value={exp.data?.length ?? "—"}
          tone={exp.data?.length ? "warn" : "ok"}
        />
      </FigureRow>
    </div>
  );
}
