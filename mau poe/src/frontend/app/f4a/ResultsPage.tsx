import { useState } from "react";
import {
  Accordion,
  Button,
  InlineAlert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Icon,
  PageHeader,
  ProgressBar,
  StatusChip,
  formatDate,
  useDesign,
} from "../design";
import { useResource } from "../data";
import { get } from "../api";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { GoButton, LoadError, PageSkeleton } from "../ui";
import { MetricTile, SegmentedDonut, TileRow, Widget } from "../dash/widgets";
import type { ResultCriterion, ResultUnit, ResultsModel } from "./models";
import { ResultChip } from "./shared";

type Row = {
  unitCode: string;
  unitTitle: string;
  criterionCode: string;
  criterion: string;
  result: string;
  decidedOn: string;
  decidedBy: string;
};

/** Quotes every cell so a comma or a quote inside a criterion never breaks the file. */
function toCsv(rows: Row[], header: string[]): string {
  const q = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const body = rows.map((r) =>
    [r.unitCode, r.unitTitle, r.criterionCode, r.criterion, r.result, r.decidedOn, r.decidedBy]
      .map(q)
      .join(","),
  );
  return [header.map(q).join(","), ...body].join("\r\n");
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function History({ k }: { k: ResultCriterion }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  if (!k.history.length) return <p className="poe-muted">{t("res.no_history")}</p>;
  return (
    <ol className="poe-f4a-hist">
      {[...k.history].reverse().map((h) => (
        <li key={h.id} className={h.status === "corrected" ? "is-corrected" : ""}>
          <span className="poe-f4a-hist__top">
            <ResultChip result={h.outcome} size="sm" />
            <span className="poe-muted">
              {t("res.revision", { n: h.revision })} · {formatDate(h.at, locale, timeZone)}
              {h.by ? ` · ${h.by}` : ""}
            </span>
            {h.status === "corrected" ? (
              <StatusChip type="info" size="sm" label={t("res.corrected")} />
            ) : null}
          </span>
          {h.rationale ? <span className="poe-f4a-hist__why">{h.rationale}</span> : null}
        </li>
      ))}
    </ol>
  );
}

function CriterionRow({ k }: { k: ResultCriterion }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const [open, setOpen] = useState(false);
  return (
    <li className="poe-f4a-crit">
      <div className="poe-f4a-crit__head">
        <span className="poe-f4a-crit__code">{k.code}</span>
        <span className="poe-f4a-crit__text">
          {k.text}
          {!k.required ? <span className="poe-muted"> · {t("res.optional")}</span> : null}
        </span>
        <ResultChip result={k.result} size="sm" />
      </div>
      <div className="poe-f4a-crit__meta poe-muted">
        {k.decidedAt
          ? t("res.decided", {
              date: formatDate(k.decidedAt, locale, timeZone),
              by: k.decidedBy ?? t("res.assessor"),
            })
          : t("res.not_decided_yet", { state: t(`criterion.${k.evidenceState}` as Key) })}
      </div>
      {k.rationale ? (
        <blockquote className="poe-f4a-crit__why">
          <Icon name="message" size={14} /> {k.rationale}
        </blockquote>
      ) : null}
      {k.history.length > 1 || k.corrected ? (
        <>
          <button
            type="button"
            className="poe-link"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? t("res.hide_history") : t("res.show_history", { count: k.history.length })}
          </button>
          {open ? <History k={k} /> : null}
        </>
      ) : null}
    </li>
  );
}

function UnitBlock({ u }: { u: ResultUnit }) {
  const t = useT();
  return (
    <div className="poe-f4a-unit">
      <div className="poe-f4a-unit__head">
        <ResultChip result={u.result} />
        <ProgressBar
          value={u.pctAssessed}
          label={t("res.assessed")}
          caption={t("res.unit_counts", {
            competent: u.counts.competent,
            notYet: u.counts.notYet,
            none: u.counts.notAssessed,
          })}
          size="md"
        />
      </div>
      <ul className="poe-f4a-crits" role="list">
        {u.criteria.map((k) => (
          <CriterionRow key={k.id} k={k} />
        ))}
      </ul>
    </div>
  );
}

/** The learner's results transcript. Provisional until the portfolio is verified, and says so at the top. */
export function ResultsPage() {
  const t = useT();
  const r = useResource<ResultsModel>("/learner/results");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;

  const exportCsv = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await get<{ rows: Row[] }>("/learner/results/rows");
      download(
        "my-results.csv",
        toCsv(res.rows, [
          t("res.csv.unit_code"),
          t("res.csv.unit"),
          t("res.csv.code"),
          t("res.csv.criterion"),
          t("res.csv.result"),
          t("res.csv.date"),
          t("res.csv.by"),
        ]),
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="poe-page poe-f4a">
      <PageHeader
        title={t("res.title")}
        purpose={t("res.purpose")}
        primaryAction={
          <Button variant="secondary" leadingIcon="download" onClick={exportCsv} loading={busy}>
            {t("res.download")}
          </Button>
        }
      />
      {d.provisional ? (
        <InlineAlert tone="info" title={t("res.provisional_title")}>
          {t("res.provisional_body")}
        </InlineAlert>
      ) : null}
      {failed ? (
        <InlineAlert tone="danger" title={t("res.download_failed")}>
          {t("res.download_failed_body")}
        </InlineAlert>
      ) : null}

      <TileRow>
        <MetricTile
          label={t("res.tile.units")}
          value={`${d.summary.unitsCompetent}/${d.summary.unitsTotal}`}
          icon="folder"
          tone={d.summary.overall === "competent" ? "success" : "neutral"}
          caption={t("res.tile.units_caption")}
        />
        <MetricTile
          label={t("res.tile.competent")}
          value={d.totals.competent}
          icon="check-circle"
          tone="success"
          caption={t("res.tile.of", { total: d.totals.criteria })}
          meter={d.totals.criteria ? (d.totals.competent / d.totals.criteria) * 100 : 0}
        />
        <MetricTile
          label={t("res.tile.not_yet")}
          value={d.totals.notYet}
          icon="refresh"
          tone={d.totals.notYet ? "danger" : "neutral"}
          caption={d.totals.notYet ? t("res.tile.not_yet_caption") : t("res.tile.not_yet_none")}
        />
        <MetricTile
          label={t("res.tile.waiting")}
          value={d.totals.notAssessed}
          icon="clock"
          tone="warning"
          caption={t("res.tile.waiting_caption")}
        />
      </TileRow>

      <div className="poe-grid poe-grid--main">
        <Card>
          <CardHeader title={t("res.units_title")} />
          <CardBody>
            {d.units.length === 0 ? (
              <EmptyState
                compact
                illustration="portfolio"
                title={t("res.empty_title")}
                description={t("res.empty_body")}
                level={3}
              />
            ) : (
              <Accordion
                headingLevel={3}
                defaultOpen={d.units
                  .filter((u) => u.result === "not_yet_competent")
                  .map((u) => u.id)}
                items={d.units.map((u) => ({
                  id: u.id,
                  title: `${u.code} · ${u.title}`,
                  meta: <ResultChip result={u.result} size="sm" />,
                  content: <UnitBlock u={u} />,
                }))}
              />
            )}
          </CardBody>
        </Card>

        <div className="poe-stack-v">
          <Widget title={t("res.mix_title")} id="res-mix">
            <SegmentedDonut
              title={t("res.mix_chart")}
              centre={d.totals.criteria}
              centreCaption={t("res.mix_caption")}
              parts={[
                { label: t("res.result.competent"), value: d.totals.competent, tone: "success" },
                {
                  label: t("res.result.not_yet_competent"),
                  value: d.totals.notYet,
                  tone: "danger",
                },
                {
                  label: t("res.result.not_assessed"),
                  value: d.totals.notAssessed,
                  tone: "neutral",
                },
              ]}
            />
          </Widget>
          {d.canAppeal ? (
            <Card variant="tinted">
              <CardHeader title={t("res.appeal_title")} />
              <CardBody>
                <p>{t("res.appeal_body")}</p>
                <GoButton href="/appeals" variant="secondary" leadingIcon="flag">
                  {t("res.appeal_cta")}
                </GoButton>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
