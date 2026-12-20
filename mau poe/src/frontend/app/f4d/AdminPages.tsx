import { InlineAlert, PageHeader, StatusChip, formatDate, useDesign } from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton } from "../ui";
import {
  ActivityGrid,
  ColumnChart,
  FactList,
  MetricTile,
  RankList,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type { AdminDashboard, QualityView, SecurityView, StorageView } from "./models";
import "./f4d.css";

const bytesText = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)} GB`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : n >= 1e3
        ? `${Math.round(n / 1e3)} KB`
        : `${n} B`;
const dayLabel = (iso: string, locale: string, tz: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: tz }).format(
    new Date(`${iso}T12:00:00Z`),
  );

export function AdminDashboardPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<AdminDashboard>("/dash/admin");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const ok = d.health.status === "ok" || d.health.status === "healthy";
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("ad.title")} purpose={t("ad.purpose")} />
      <TileRow className="is-5">
        <MetricTile
          label={t("ad.tile.health")}
          value={
            d.health.status === "unknown" ? t("ad.unknown") : ok ? t("ad.ok") : t("ad.attention")
          }
          icon="shield"
          tone={ok ? "success" : d.health.status === "unknown" ? "neutral" : "warning"}
          caption={t("ad.tile.health_caption", {
            failing: d.health.probesFailing,
            total: d.health.probes,
          })}
        />
        <MetricTile
          label={t("ad.tile.users")}
          value={d.users.total}
          icon="users"
          caption={t("ad.tile.users_caption", { recent: d.users.signedInRecently })}
        />
        <MetricTile
          label={t("ad.tile.sessions")}
          value={d.sessions.active}
          icon="user"
          caption={t("ad.tile.sessions_caption")}
        />
        <MetricTile
          label={t("ad.tile.queue")}
          value={d.queue.pending}
          icon="bell"
          tone={d.queue.failed ? "warning" : "neutral"}
          caption={t("ad.tile.queue_caption", { failed: d.queue.failed })}
        />
        <MetricTile
          label={t("ad.tile.backup")}
          value={
            d.health.backupAgeDays === null ? "–" : t("as.days", { count: d.health.backupAgeDays })
          }
          icon="download"
          tone={
            d.health.backupAgeDays === null || d.health.backupAgeDays > 2 ? "warning" : "success"
          }
          caption={t("ad.tile.backup_caption")}
        />
      </TileRow>
      {d.health.backupAgeDays === null ? (
        <InlineAlert tone="warning" title={t("ad.no_backup_title")}>
          {t("ad.no_backup_body")}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("ad.audit.title")}
          id="ad-audit"
          kicker={t("ad.audit.kicker", { total: d.audit.total })}
        >
          <ColumnChart
            data={d.audit.perDay.map((x, i, all) => ({
              label: dayLabel(x.day, locale, timeZone),
              value: x.count,
              highlight: i === all.length - 1,
            }))}
            title={t("ad.audit.chart")}
            valueLabel={t("ad.audit.series")}
            height={150}
          />
        </Widget>
        <Widget title={t("ad.roles.title")} id="ad-roles">
          <SegmentedDonut
            title={t("ad.roles.chart")}
            centre={d.users.total}
            centreCaption={t("ad.tile.users")}
            parts={d.users.byRole.slice(0, 6).map((x, i) => ({
              label: x.role,
              value: x.count,
              tone: (["brand", "success", "warning", "info", "neutral", "danger"] as const)[i % 6],
            }))}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("ad.families.title")}
          id="ad-families"
          empty={d.audit.families.length ? null : { title: t("ad.families.empty") }}
        >
          <RankList
            title={t("ad.families.title")}
            empty=""
            items={d.audit.families.map((x) => ({ id: x.family, label: x.family, value: x.count }))}
          />
        </Widget>
        <Widget title={t("ad.records.title")} id="ad-records">
          <FactList
            items={[
              { label: t("ad.records.portfolios"), value: d.records.portfolios },
              { label: t("ad.records.staff"), value: d.records.staff },
              { label: t("ad.records.units"), value: d.records.units },
              { label: t("ad.records.suspended"), value: d.users.suspended },
            ]}
          />
        </Widget>
      </div>
    </div>
  );
}

export function SecurityPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<SecurityView>("/dash/admin/security");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const perDay = Object.fromEntries(d.denied.perDay.map((x) => [x.day, x.count]));
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("sc.title")} purpose={t("sc.purpose", { days: d.days })} />
      <TileRow>
        <MetricTile
          label={t("sc.tile.denied")}
          value={d.denied.total}
          icon="shield"
          tone={d.denied.total > 50 ? "warning" : "neutral"}
          caption={t("sc.tile.denied_caption", { days: d.days })}
        />
        <MetricTile
          label={t("sc.tile.sensitive")}
          value={d.sensitive.total}
          icon="alert"
          caption={t("sc.tile.sensitive_caption")}
        />
        <MetricTile
          label={t("sc.tile.exports")}
          value={d.exports}
          icon="download"
          caption={t("sc.tile.exports_caption")}
        />
        <MetricTile
          label={t("sc.tile.mail")}
          value={d.failedNotifications}
          icon="bell"
          tone={d.failedNotifications ? "warning" : "success"}
          caption={t("sc.tile.mail_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget title={t("sc.perday.title")} id="sc-perday">
          <ActivityGrid
            days={perDay}
            end={d.denied.perDay[d.denied.perDay.length - 1]?.day ?? ""}
            weeks={Math.max(2, Math.ceil(d.days / 7))}
            weekdayLabels={["M", "T", "W", "T", "F", "S", "S"]}
            title={t("sc.perday.chart")}
            cellLabel={(dy, n) =>
              t("sc.perday.cell", { count: n, date: dayLabel(dy, locale, timeZone) })
            }
            lessLabel={t("ld.activity.less")}
            moreLabel={t("ld.activity.more")}
          />
        </Widget>
        <Widget
          title={t("sc.reason.title")}
          id="sc-reason"
          empty={
            d.denied.byReason.length
              ? null
              : { title: t("sc.reason.empty_title"), description: t("sc.reason.empty_body") }
          }
        >
          <RankList
            title={t("sc.reason.title")}
            empty=""
            items={d.denied.byReason.map((x) => ({
              id: x.reason,
              label: x.reason,
              value: x.count,
            }))}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("sc.actors.title")}
          id="sc-actors"
          empty={d.denied.topActors.length ? null : { title: t("sc.actors.empty") }}
        >
          <RankList
            title={t("sc.actors.title")}
            empty=""
            items={d.denied.topActors.map((x) => ({ id: x.actor, label: x.actor, value: x.count }))}
          />
        </Widget>
        <Widget
          title={t("sc.recent.title")}
          id="sc-recent"
          empty={d.sensitive.recent.length ? null : { title: t("sc.recent.empty") }}
        >
          <ul className="poe-f4d-rows">
            {d.sensitive.recent.map((x) => (
              <li key={`${x.at}${x.action}${x.entityId}`} className="poe-f4d-row">
                <div className="poe-f4d-row__main">
                  <strong>{x.action}</strong>
                  <span className="poe-muted">
                    {x.actor} {x.entityId}
                  </span>
                </div>
                <span className="poe-muted">{formatDate(x.at, locale, timeZone)}</span>
              </li>
            ))}
          </ul>
        </Widget>
      </div>
      <p className="poe-muted">{t("sc.chain", { count: d.chain.entries })}</p>
    </div>
  );
}

export function StoragePage() {
  const t = useT();
  const r = useResource<StorageView>("/dash/admin/storage");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("st.title")} purpose={t("st.purpose")} />
      <TileRow>
        <MetricTile
          label={t("st.tile.files")}
          value={d.files.count}
          icon="file"
          caption={t("st.tile.files_caption", { size: bytesText(d.files.bytes) })}
        />
        <MetricTile
          label={t("st.tile.mean")}
          value={bytesText(d.files.meanBytes)}
          icon="camera"
          caption={t("st.tile.mean_caption")}
        />
        <MetricTile
          label={t("st.tile.holds")}
          value={d.holds.active}
          icon="shield"
          tone={d.holds.active ? "info" : "neutral"}
          caption={t("st.tile.holds_caption")}
        />
        <MetricTile
          label={t("st.tile.quarantine")}
          value={d.quarantine}
          icon="alert"
          tone={d.quarantine ? "warning" : "success"}
          caption={t("st.tile.quarantine_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--two">
        <Widget title={t("st.kind.title")} id="st-kind">
          <SegmentedDonut
            title={t("st.kind.chart")}
            centre={bytesText(d.files.bytes)}
            centreCaption={t("st.kind.caption")}
            parts={d.byKind.map((k, i) => ({
              label: t(`ld.kind.${k.kind}` as Key),
              value: k.bytes,
              tone: (["brand", "info", "warning", "neutral"] as const)[i % 4],
            }))}
          />
          <FactList
            items={d.byKind.map((k) => ({
              label: t(`ld.kind.${k.kind}` as Key),
              value: `${k.files} · ${bytesText(k.bytes)}`,
            }))}
          />
        </Widget>
        <Widget
          title={t("st.heavy.title")}
          id="st-heavy"
          empty={d.heaviest.length ? null : { title: t("st.heavy.empty") }}
        >
          <RankList
            title={t("st.heavy.title")}
            empty=""
            items={d.heaviest.map((h) => ({
              id: h.portfolioId,
              label: h.portfolioId,
              value: Math.round(h.bytes / 1024),
              caption: `${h.files} · ${bytesText(h.bytes)}`,
            }))}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("st.holds.title")}
          id="st-holds"
          empty={
            d.holds.items.length
              ? null
              : { title: t("st.holds.empty_title"), description: t("st.holds.empty_body") }
          }
        >
          <ul className="poe-f4d-rows">
            {d.holds.items.map((h) => (
              <li key={h.id} className="poe-f4d-row">
                <div className="poe-f4d-row__main">
                  <strong>
                    {h.scope} {h.targetId}
                  </strong>
                  <span className="poe-muted">{h.reason}</span>
                </div>
              </li>
            ))}
          </ul>
        </Widget>
        <Widget title={t("st.disposal.title")} id="st-disposal">
          <FactList
            items={[
              { label: t("st.disposal.proposed"), value: d.disposals.proposed },
              { label: t("st.disposal.approved"), value: d.disposals.approved },
              { label: t("st.disposal.done"), value: d.disposals.done },
              { label: t("st.orphans"), value: d.orphans },
            ]}
          />
          <p className="poe-muted">{t("st.disposal.note")}</p>
        </Widget>
      </div>
    </div>
  );
}

export function QualityPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<QualityView>("/dash/admin/quality");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("qa.title")} purpose={t("qa.purpose")} />
      <TileRow>
        <MetricTile
          label={t("qa.tile.pass")}
          value={d.runs.passRatePct === null ? "–" : `${d.runs.passRatePct}%`}
          icon="check-circle"
          meter={d.runs.passRatePct ?? undefined}
          caption={t("qa.tile.pass_caption", { count: d.runs.total })}
        />
        <MetricTile
          label={t("qa.tile.failed")}
          value={d.runs.failed}
          icon="flag"
          tone={d.runs.failed ? "warning" : "success"}
          caption={t("qa.tile.failed_caption")}
        />
        <MetricTile
          label={t("qa.tile.accepted")}
          value={`${d.acceptance.accepted}/${d.acceptance.features}`}
          icon="award"
          caption={t("qa.tile.accepted_caption")}
          meter={
            d.acceptance.features
              ? Math.round((d.acceptance.accepted / d.acceptance.features) * 100)
              : undefined
          }
        />
        <MetricTile
          label={t("qa.tile.pending")}
          value={d.acceptance.pending}
          icon="clock"
          caption={t("qa.tile.pending_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--two">
        <Widget title={t("qa.runs.title")} id="qa-runs" kicker={t("qa.runs.kicker")}>
          <ColumnChart
            data={d.runs.perDay.map((x) => ({
              label: dayLabel(x.day, locale, timeZone),
              value: x.count,
            }))}
            title={t("qa.runs.chart")}
            valueLabel={t("qa.runs.series")}
            height={140}
          />
        </Widget>
        <Widget
          title={t("qa.acc.title")}
          id="qa-acc"
          empty={
            d.acceptance.features
              ? null
              : { title: t("qa.acc.empty_title"), description: t("qa.acc.empty_body") }
          }
        >
          <SegmentedDonut
            title={t("qa.acc.chart")}
            centre={d.acceptance.features}
            centreCaption={t("qa.acc.caption")}
            parts={[
              { label: t("qa.acc.accepted"), value: d.acceptance.accepted, tone: "success" },
              { label: t("qa.acc.rejected"), value: d.acceptance.rejected, tone: "danger" },
              { label: t("qa.acc.pending"), value: d.acceptance.pending, tone: "neutral" },
            ]}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("qa.recent.title")}
          id="qa-recent"
          empty={d.runs.recent.length ? null : { title: t("qa.recent.empty") }}
        >
          <ul className="poe-f4d-rows">
            {d.runs.recent.map((x) => (
              <li key={x.runId} className="poe-f4d-row">
                <div className="poe-f4d-row__main">
                  <strong>{x.code || x.runId}</strong>
                  <span className="poe-muted">{x.profile}</span>
                </div>
                <StatusChip
                  type={x.ok ? "covered" : "missing"}
                  label={x.ok ? t("qa.passed") : t("qa.failed_count", { count: x.failed })}
                />
              </li>
            ))}
          </ul>
        </Widget>
        <Widget
          title={t("qa.latest.title")}
          id="qa-latest"
          empty={d.latest.length ? null : { title: t("qa.latest.empty") }}
        >
          <ul className="poe-f4d-rows">
            {d.latest.map((x) => (
              <li key={`${x.code}${x.at}`} className="poe-f4d-row">
                <div className="poe-f4d-row__main">
                  <strong>{x.code}</strong>
                  <span className="poe-muted">{x.by ?? ""}</span>
                </div>
                <StatusChip
                  type={
                    /^accept/.test(x.decision)
                      ? "covered"
                      : /^reject/.test(x.decision)
                        ? "missing"
                        : "waiting"
                  }
                  label={x.decision}
                />
              </li>
            ))}
          </ul>
        </Widget>
      </div>
    </div>
  );
}
