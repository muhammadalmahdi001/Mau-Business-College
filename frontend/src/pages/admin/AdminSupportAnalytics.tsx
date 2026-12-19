import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Table } from "../../components/portal/Primitives";
import { LoadingState } from "../../components/portal/StateViews";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { A19_LINKS } from "../../lib/a19-links";

type Rows = Record<string, string | number>[];
const links = [{ to: "/admin/dashboard", label: "Dashboard" }, ...A19_LINKS];

function DataTable({ rows }: { rows: Rows }) {
  if (rows.length === 0) return <p className="text-sm text-ink/60">Nothing to show yet.</p>;
  const columns = Object.keys(rows[0]);
  return <Table columns={columns} rows={rows.map((r) => columns.map((c) => String(r[c] ?? "")))} />;
}

function Block({
  title,
  path,
  note,
  pick,
}: {
  title: string;
  path: string;
  note: string;
  pick: (d: any) => Rows;
}) {
  const [rows, setRows] = useState<Rows | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [extra, setExtra] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<any>(path)
      .then((d) => {
        setRows(pick(d));
        setExtra(typeof d.note === "string" ? d.note : null);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Could not load this report."));
  }, [path]);
  return (
    <PortalSection title={title}>
      <p className="mb-3 text-sm text-ink/60">{note}</p>
      {extra && <p className="mb-3 text-sm text-ink/60">{extra}</p>}
      {err && <p className="text-sm text-navy-dark">{err}</p>}
      {!rows && !err && <LoadingState />}
      {rows && <DataTable rows={rows} />}
    </PortalSection>
  );
}

export default function AdminSupportAnalytics() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Learning support analytics</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Aggregates only. Resource views cover the last 90 days; completions and interventions are
        all-time.
      </p>
      <Block
        title="Learning-resource effectiveness"
        path="/insights/resource-effectiveness"
        pick={(d) => d.rows}
        note="Which lessons students reach and finish. Lessons needing attention are listed first."
      />
      <Block
        title="Trainer support needs"
        path="/insights/trainer-support"
        pick={(d) => d.rows}
        note="Marking workload and open interventions, to decide where to offer help."
      />
      <Block
        title="Learning-support interventions"
        path="/insights/interventions"
        pick={(d) => d.rows}
        note="Interventions opened by trainers, how fast they close, and office-hour follow-through."
      />
    </PortalShell>
  );
}
