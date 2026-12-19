// B2 ROOT-026 — which roles may open each kind of business record, and who was turned away.
// Routes called: GET /registry-b2-governance/record-gate, GET /record-gate/denials
import { Loaded, useGet, when } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type Gate = { domain: string; roles: string[]; deniedLast30Days: number }[];
type Den = { id: string; domain: string; who: string; at: string; detail: unknown }[];
const pretty = (s: string) => s.replace(/_/g, " ");

export default function RecordGateScreen() {
  const g = useGet<Gate>(`${BASE}/record-gate`);
  const d = useGet<Den>(`${BASE}/record-gate/denials`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Who may open business records"
        intro="Personnel files, contracts, grievances and similar records can be opened only by the roles listed here. A person can always read their own. Every refusal is written to the audit log."
      />
      <Loaded q={g}>
        {(rows) => (
          <div className="grid gap-3 sm:grid-cols-2">
            {rows.map((r) => (
              <Card key={r.domain} title={pretty(r.domain)}>
                <p className="text-sm">{r.roles.map(pretty).join(", ")}</p>
                <p className="mt-1 text-xs text-ink/70">
                  Refused in the last 30 days:{" "}
                  <ToneBadge
                    text={String(r.deniedLast30Days)}
                    tone={r.deniedLast30Days > 0 ? "warn" : "ok"}
                  />
                </p>
              </Card>
            ))}
          </div>
        )}
      </Loaded>
      <h2 className="text-base font-semibold">Recent refusals</h2>
      <Loaded q={d}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nobody has been refused access.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className="p-2">Who</th>
                    <th className="p-2">Record type</th>
                    <th className="p-2">When</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-line/60">
                      <td className="p-2">{r.who || "Unknown"}</td>
                      <td className="p-2">{pretty(r.domain)}</td>
                      <td className="p-2">{when(r.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
