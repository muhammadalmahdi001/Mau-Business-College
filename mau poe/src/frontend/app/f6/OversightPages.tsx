import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  PageHeader,
  StatusChip,
  formatDate,
  useDesign,
  type Column,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton } from "../ui";
import { MetricTile, TileRow } from "../dash/widgets";

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function saveCsv(name: string, head: string[], rows: unknown[][]) {
  const text = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Report {
  generatedAt: string;
  programme: string | null;
  sampled: number;
  plan: {
    id: string;
    seed: string;
    algorithm: string;
    population: number;
    selected: number;
  } | null;
  kpis: Record<
    "toVerify" | "verified" | "returned" | "openFindings" | "actionsOpen" | "actionsOverdue",
    number
  >;
  assessors: Array<{
    id: string;
    name: string;
    decisions: number;
    competent: number;
    competentPercent: number;
    population: number;
    sampled: number;
    findings: number;
  }>;
  rows: Array<{
    portfolioId: string;
    learner: { id: string; name: string };
    assessor: { id: string; name: string };
    decisions: number;
    competent: number;
    risk: string;
    state: string;
    openFindings: number;
    lastDecisionAt: string | null;
  }>;
}

/** Verifier report: the numbers behind sampling and verification, with a CSV export. */
export function VerifierReportPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<Report>("/verify/report");
  const m = r.data;
  const aCols: Column<Report["assessors"][number]>[] = [
    { id: "n", header: t("vr.col.assessor"), cell: (a) => a.name },
    { id: "d", header: t("vr.col.decisions"), cell: (a) => a.decisions },
    { id: "c", header: t("vr.col.competent"), cell: (a) => `${a.competentPercent}%` },
    { id: "s", header: t("vr.col.sampled"), cell: (a) => `${a.sampled}/${a.population}` },
    { id: "f", header: t("vr.col.findings"), cell: (a) => a.findings },
  ];
  const rCols: Column<Report["rows"][number]>[] = [
    { id: "l", header: t("vr.col.learner"), cell: (x) => x.learner.name },
    { id: "a", header: t("vr.col.assessor"), cell: (x) => x.assessor.name },
    {
      id: "k",
      header: t("vr.col.risk"),
      cell: (x) => (
        <StatusChip
          type={x.risk === "high" ? "returned" : x.risk === "medium" ? "waiting" : "accepted"}
          label={x.risk}
        />
      ),
    },
    { id: "s", header: t("vr.col.state"), cell: (x) => x.state.replace(/_/g, " ") },
    { id: "f", header: t("vr.col.findings"), cell: (x) => x.openFindings },
    {
      id: "t",
      header: t("vr.col.last"),
      cell: (x) => (x.lastDecisionAt ? formatDate(x.lastDecisionAt, locale, timeZone) : "—"),
    },
  ];
  const csv = () =>
    m &&
    saveCsv(
      "verification-report.csv",
      [
        "Learner",
        "Assessor",
        "Decisions",
        "Competent",
        "Risk",
        "State",
        "Open findings",
        "Last decision",
      ],
      m.rows.map((x) => [
        x.learner.name,
        x.assessor.name,
        x.decisions,
        x.competent,
        x.risk,
        x.state,
        x.openFindings,
        x.lastDecisionAt ?? "",
      ]),
    );
  return (
    <div className="poe-page">
      <PageHeader
        title={t("vr.title")}
        purpose={t("vr.purpose")}
        primaryAction={
          m ? (
            <Button variant="secondary" onClick={csv}>
              {t("vr.csv")}
            </Button>
          ) : undefined
        }
      />
      {r.error ? <LoadError error={r.error} onRetry={r.reload} titleKey="vr.error" /> : null}
      {!r.error && !m ? <PageSkeleton /> : null}
      {m ? (
        <div className="poe-stack-v">
          <TileRow>
            {(Object.keys(m.kpis) as Array<keyof Report["kpis"]>).map((k) => (
              <MetricTile key={k} label={t(`vr.k.${k}` as Key)} value={m.kpis[k]} />
            ))}
          </TileRow>
          {m.plan ? (
            <Card>
              <CardHeader title={t("vr.plan")} level={2} />
              <CardBody>
                <p style={{ margin: 0 }}>
                  {t("vr.plan_line", {
                    selected: m.plan.selected,
                    population: m.plan.population,
                    algorithm: m.plan.algorithm,
                  })}
                </p>
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title={t("vr.assessors")} level={2} />
            <CardBody>
              <DataTable
                columns={aCols}
                rows={m.assessors}
                rowId={(a) => a.id}
                caption={t("vr.assessors")}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("vr.rows")} level={2} />
            <CardBody>
              {m.rows.length ? (
                <DataTable
                  columns={rCols}
                  rows={m.rows}
                  rowId={(x) => x.portfolioId}
                  caption={t("vr.rows")}
                />
              ) : (
                <EmptyState illustration="portfolio" title={t("vr.empty")} description="" />
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

interface Coverage {
  total: number;
  used: number;
  rows: Array<{
    code: string;
    title: string;
    screen: string | null;
    runs: number;
    failed: number;
    last: string | null;
  }>;
}

/** Admin view of which of the 279 features people have actually used. */
export function CoveragePage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<Coverage>("/f5/coverage");
  const [unused, setUnused] = useState(false);
  const m = r.data;
  const rows = (m?.rows ?? []).filter((x) => !unused || x.runs === 0);
  const cols: Column<Coverage["rows"][number]>[] = [
    {
      id: "f",
      header: t("cv.col.feature"),
      cell: (x) => (
        <>
          <strong>{x.code}</strong> {x.title}
        </>
      ),
    },
    { id: "s", header: t("cv.col.screen"), cell: (x) => x.screen ?? "—" },
    { id: "r", header: t("cv.col.runs"), cell: (x) => x.runs },
    { id: "x", header: t("cv.col.failed"), cell: (x) => x.failed },
    {
      id: "l",
      header: t("cv.col.last"),
      cell: (x) => (x.last ? formatDate(x.last, locale, timeZone) : t("cv.never")),
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader title={t("cv.title")} purpose={t("cv.purpose")} />
      {r.error ? <LoadError error={r.error} onRetry={r.reload} titleKey="cv.error" /> : null}
      {!r.error && !m ? <PageSkeleton /> : null}
      {m ? (
        <Card>
          <CardBody>
            <p style={{ marginTop: 0 }}>{t("cv.used", { used: m.used, total: m.total })}</p>
            <label
              style={{ display: "inline-flex", gap: 8, alignItems: "center", marginBottom: 12 }}
            >
              <input
                type="checkbox"
                checked={unused}
                onChange={(e) => setUnused(e.target.checked)}
              />{" "}
              {t("cv.only_unused")}
            </label>
            <DataTable columns={cols} rows={rows} rowId={(x) => x.code} caption={t("cv.title")} />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
