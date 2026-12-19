// B2 HRM-011 — who is in each department right now.
// Routes called: GET /registry-b2-hr/departments/roster
import { Loaded, useGet } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-hr";
type Dept = {
  id: string;
  name: string;
  members: {
    assignmentId: string;
    userId: string;
    name: string;
    position: string;
    isPrimary: boolean;
  }[];
};

export default function HrDepartmentRosterScreen() {
  const q = useGet<Dept[]>(`${BASE}/departments/roster`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Department roster"
        intro="Current assignments. Change a person's department from their personnel file."
      />
      <Loaded q={q} empty={<Empty>No departments yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No departments yet.</Empty>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {rows.map((d) => (
                <Card key={d.id} title={`${d.name} (${d.members.length})`}>
                  {d.members.length === 0 ? (
                    <Empty>Nobody is assigned.</Empty>
                  ) : (
                    <ul className="divide-y divide-line text-sm">
                      {d.members.map((m) => (
                        <li key={m.assignmentId} className="py-2">
                          {m.name} · {m.position}{" "}
                          {m.isPrimary ? (
                            <ToneBadge text="Main" tone="ok" />
                          ) : (
                            <ToneBadge text="Secondary" tone="neutral" />
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
