// B3 ROOT-026 — which personnel, contract and grievance routes sit behind the business-record gate, and who was refused.
// Routes called: GET /registry-b3-hr/gates/{coverage,refusals}
import { Loaded, useGet, when } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b3-hr";
type Entry = {
  id: string;
  label: string;
  domain: string;
  file: string;
  guarded: boolean;
  note: string;
  roles: string[];
  verified: boolean | null;
  mismatch: boolean;
};
type Coverage = {
  summary: { total: number; guarded: number; unguarded: number };
  sourceChecked: boolean;
  entries: Entry[];
  deniedLast30Days: number;
  maskedViewsLast30Days: number;
};
type Refusal = { id: string; domain: string; who: string; at: string };

export default function GateCoverageScreen() {
  const cov = useGet<Coverage>(`${BASE}/gates/coverage`);
  const ref = useGet<Refusal[]>(`${BASE}/gates/refusals`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Personnel record gate coverage"
        intro="Every route that reads or changes staff, contract or grievance records should check who is asking. This lists each one, whether it does, and who was turned away."
      />
      <Loaded q={cov}>
        {(c) => (
          <>
            <FigureRow>
              <Figure label="Routes tracked" value={c.summary.total} />
              <Figure label="Guarded" value={c.summary.guarded} tone="ok" />
              <Figure
                label="Not guarded"
                value={c.summary.unguarded}
                tone={c.summary.unguarded ? "danger" : "ok"}
              />
              <Figure label="Refusals, 30 days" value={c.deniedLast30Days} />
            </FigureRow>
            {c.entries.some((e) => e.mismatch) && (
              <Banner tone="danger" title="The code disagrees with this list">
                At least one entry says it is guarded but the source file does not contain the
                check. Fix the code or the list.
              </Banner>
            )}
            {!c.sourceChecked && (
              <Hint>
                The server could not read its own source files, so the guard marks below are taken
                from the list and have not been confirmed against the code.
              </Hint>
            )}
            <DataTable
              caption="Route coverage"
              rows={c.entries}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: "l",
                  head: "Route",
                  cell: (e) => (
                    <span>
                      <strong>{e.label}</strong>
                      <span className="block text-xs text-ink/60">{e.note}</span>
                    </span>
                  ),
                  sort: (e) => e.label,
                },
                { key: "d", head: "Record type", cell: (e) => e.domain.replace(/_/g, " ") },
                {
                  key: "r",
                  head: "Roles allowed",
                  cell: (e) => e.roles.map((x) => x.replace(/_/g, " ").toLowerCase()).join(", "),
                },
                {
                  key: "g",
                  head: "Guarded",
                  cell: (e) => (
                    <ToneBadge text={e.guarded ? "Yes" : "No"} tone={e.guarded ? "ok" : "danger"} />
                  ),
                },
                {
                  key: "v",
                  head: "Confirmed in code",
                  cell: (e) => (e.verified === null ? "Not checked" : e.verified ? "Yes" : "No"),
                },
              ]}
            />
          </>
        )}
      </Loaded>
      <Card title="Recent refusals">
        <Loaded q={ref} empty={<Empty>Nobody has been refused recently.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nobody has been refused recently.</Empty>
            ) : (
              <ul className="divide-y text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="py-2">
                    {when(r.at)} · {r.who || "Unknown"} · {r.domain.replace(/_/g, " ")}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}
