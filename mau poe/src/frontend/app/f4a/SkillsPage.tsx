import {
  Accordion,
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
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { GoButton, LoadError, PageSkeleton } from "../ui";
import { CriterionChip } from "../ui";
import { FactList, MetricTile, RadarChart, SegmentedDonut, TileRow, Widget } from "../dash/widgets";
import type { SkillCriterion, SkillsModel } from "./models";

function KindDots({ kinds }: { kinds: SkillCriterion["kinds"] }) {
  const t = useT();
  if (!kinds.length) return <span className="poe-muted">–</span>;
  return (
    <span className="poe-f4a-kinds">
      {kinds.map((k) => (
        <span key={k} className="poe-f4a-kind" title={t(`ld.kind.${k}` as Key)}>
          <Icon
            name={
              k === "image" ? "image" : k === "video" ? "video" : k === "audio" ? "mic" : "file"
            }
            size={14}
          />
          <span className="poe-sr-only">{t(`ld.kind.${k}` as Key)}</span>
        </span>
      ))}
    </span>
  );
}

function CriterionLine({ k }: { k: SkillCriterion }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  return (
    <li className="poe-f4a-skill">
      <div className="poe-f4a-skill__head">
        <span className="poe-f4a-crit__code">{k.code}</span>
        <span className="poe-f4a-crit__text">{k.text}</span>
        <CriterionChip status={k.status} />
      </div>
      <div className="poe-f4a-skill__meta">
        <span>{t("skl.evidence_count", { count: k.evidence.total })}</span>
        <KindDots kinds={k.kinds} />
        <span className="poe-muted">
          {k.lastOn
            ? t("skl.last_on", { date: formatDate(`${k.lastOn}T12:00:00Z`, locale, timeZone) })
            : t("skl.no_evidence")}
        </span>
        {k.thin && k.status !== "covered" ? (
          <StatusChip type="info" size="sm" label={t("skl.flag.thin")} />
        ) : null}
        {k.stale ? <StatusChip type="waiting" size="sm" label={t("skl.flag.stale")} /> : null}
        {k.single && k.status === "covered" ? (
          <StatusChip type="provisional" size="sm" label={t("skl.flag.single")} />
        ) : null}
      </div>
    </li>
  );
}

/** Where the learner is strong or thin, by unit and criterion, with a short list of what to add next. */
export function SkillsPage() {
  const t = useT();
  const r = useResource<SkillsModel>("/learner/skills");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const total = d.kindTotals.reduce((n, k) => n + k.count, 0);

  return (
    <div className="poe-page poe-f4a">
      <PageHeader
        title={t("skl.title")}
        purpose={t("skl.purpose")}
        primaryAction={
          <GoButton href="/evidence/new" variant="primary" leadingIcon="camera">
            {t("home.add_cta")}
          </GoButton>
        }
      />
      <TileRow>
        <MetricTile
          label={t("skl.tile.strongest")}
          value={d.strongest ? `${d.strongest.pct}%` : "–"}
          icon="star"
          tone="success"
          caption={d.strongest ? `${d.strongest.code} · ${d.strongest.title}` : t("skl.tile.none")}
        />
        <MetricTile
          label={t("skl.tile.weakest")}
          value={d.weakest ? `${d.weakest.pct}%` : "–"}
          icon="target"
          tone="warning"
          caption={d.weakest ? `${d.weakest.code} · ${d.weakest.title}` : t("skl.tile.none")}
        />
        <MetricTile
          label={t("skl.tile.thin")}
          value={d.stats.thin}
          icon="layers"
          caption={t("skl.tile.thin_caption")}
        />
        <MetricTile
          label={t("skl.tile.stale")}
          value={d.stats.stale}
          icon="clock"
          tone={d.stats.stale ? "warning" : "neutral"}
          caption={t("skl.tile.stale_caption", { days: d.staleAfterDays })}
        />
      </TileRow>

      <div className="poe-grid poe-grid--main">
        <div className="poe-stack-v">
          <Widget
            title={t("skl.next.title")}
            kicker={t("skl.next.kicker")}
            id="skl-next"
            empty={
              d.recommended.length
                ? null
                : { title: t("skl.next.empty_title"), description: t("skl.next.empty_body") }
            }
          >
            <ul className="poe-f4a-reco" role="list">
              {d.recommended.map((x) => (
                <li key={x.criterionId}>
                  <span className="poe-f4a-reco__code">{x.code}</span>
                  <span className="poe-f4a-reco__text">
                    <strong>{x.text}</strong>
                    <span className="poe-muted">
                      {x.unitCode} ·{" "}
                      {t(`skl.reason.${x.reason}` as Key, { days: x.daysSince ?? 0 })}
                      {x.required ? ` · ${t("skl.required")}` : ""}
                    </span>
                  </span>
                  <GoButton
                    href={`/evidence/new?criterion=${x.criterionId}`}
                    variant="tertiary"
                    size="S"
                    leadingIcon="camera"
                  >
                    {t("skl.add_for")}
                  </GoButton>
                </li>
              ))}
            </ul>
          </Widget>

          <Card>
            <CardHeader title={t("skl.units_title")} />
            <CardBody>
              {d.units.length === 0 ? (
                <EmptyState
                  compact
                  illustration="portfolio"
                  title={t("skl.units_empty")}
                  level={3}
                />
              ) : (
                <Accordion
                  headingLevel={3}
                  defaultOpen={d.weakest ? [d.weakest.id] : []}
                  items={d.units.map((u) => ({
                    id: u.id,
                    title: `${u.code} · ${u.title}`,
                    meta: <span className="poe-tnum">{u.pct}%</span>,
                    content: (
                      <div className="poe-stack-v poe-stack-v--sm">
                        <ProgressBar
                          value={u.pct}
                          label={t("skl.unit_cover")}
                          caption={t("skl.unit_counts", {
                            covered: u.counts.covered,
                            waiting: u.counts.waiting,
                            missing: u.counts.missing,
                          })}
                        />
                        <ul className="poe-f4a-skills" role="list">
                          {u.criteria.map((k) => (
                            <CriterionLine key={k.id} k={k} />
                          ))}
                        </ul>
                      </div>
                    ),
                  }))}
                />
              )}
            </CardBody>
          </Card>
        </div>

        <div className="poe-stack-v">
          <Widget
            title={t("skl.radar.title")}
            id="skl-radar"
            empty={d.radar.length >= 3 ? null : { title: t("skl.radar.empty") }}
          >
            <RadarChart
              axes={d.radar.map((u) => ({ label: u.code, value: u.covered, target: u.waiting }))}
              title={t("skl.radar.chart")}
              valueLabel={t("skl.radar.covered")}
              targetLabel={t("skl.radar.with_waiting")}
            />
          </Widget>
          <Widget
            title={t("skl.kinds.title")}
            id="skl-kinds"
            empty={total ? null : { title: t("skl.kinds.empty") }}
          >
            <SegmentedDonut
              title={t("skl.kinds.chart")}
              centre={total}
              centreCaption={t("ld.mix.caption")}
              parts={d.kindTotals.map((k) => ({
                label: t(`ld.kind.${k.kind}` as Key),
                value: k.count,
                tone:
                  k.kind === "image"
                    ? "brand"
                    : k.kind === "video"
                      ? "info"
                      : k.kind === "audio"
                        ? "warning"
                        : "neutral",
              }))}
            />
            <FactList items={[{ label: t("skl.kinds.single"), value: d.stats.singleKind }]} />
            <p className="poe-muted">{t("skl.kinds.tip")}</p>
          </Widget>
        </div>
      </div>
    </div>
  );
}
