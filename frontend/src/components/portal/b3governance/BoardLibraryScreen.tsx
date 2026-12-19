// B3 BRD-011 — what a board member reads: the latest approved version of each institutional report.
// Routes called: GET /registry-b3-governance/reports/library
import { Loaded, useGet, when } from "../ui51";
import { Card } from "../ui56";
import { DataTable, Empty, PageHeader } from "../ui57";

const BASE = "/registry-b3-governance";
type Figures = {
  metrics?: Record<string, string | number>;
  tables?: { name: string; columns: string[]; rows: (string | number)[][] }[];
} | null;
type Report = {
  id: string;
  title: string;
  categoryLabel: string;
  period: string;
  summary: string;
  fileUrl: string | null;
  version: number;
  approvedBy: string;
  approvedAt: string | null;
  figures: Figures;
};

export default function BoardLibraryScreen() {
  const q = useGet<Report[]>(`${BASE}/reports/library`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Board reports"
        intro="Approved institutional reports. Each carries totals only. If a report is updated you see the latest approved version."
      />
      <Loaded q={q} empty={<Empty>No report has been approved yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No report has been approved yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id}>
                  <Card title={`${r.title} · ${r.period}`}>
                    <p className="text-xs text-ink/65">
                      {r.categoryLabel} · version {r.version} · approved {when(r.approvedAt)} by{" "}
                      {r.approvedBy}
                    </p>
                    <p className="mt-1 text-sm">{r.summary}</p>
                    {r.figures?.metrics && Object.keys(r.figures.metrics).length > 0 && (
                      <dl className="mt-2 grid gap-2 sm:grid-cols-3">
                        {Object.entries(r.figures.metrics).map(([k, v]) => (
                          <div key={k} className="border p-2">
                            <dt className="text-xs text-ink/65">{k}</dt>
                            <dd className="text-lg font-semibold">{String(v)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {r.figures?.tables?.map((t) => (
                      <div key={t.name} className="mt-3">
                        <DataTable
                          caption={t.name}
                          rows={t.rows.map((row, i) => ({ i, row }))}
                          rowKey={(x) => String(x.i)}
                          columns={t.columns.map((c, ci) => ({
                            key: String(ci),
                            head: c,
                            cell: (x: { row: (string | number)[] }) => x.row[ci] ?? "",
                          }))}
                        />
                      </div>
                    ))}
                    {r.fileUrl && (
                      <p className="mt-2 text-sm">
                        <a
                          className="underline"
                          href={r.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open the full report
                        </a>
                      </p>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
