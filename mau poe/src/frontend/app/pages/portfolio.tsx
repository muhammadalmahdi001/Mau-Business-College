import { useMemo, useState } from "react";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  EvidenceThumb,
  Icon,
  InlineAlert,
  KeyValueList,
  PageHeader,
  Select,
  TextArea,
  TextField,
  Timeline,
  useToast,
  formatBytes,
  formatDate,
  useDesign,
  Card,
  CardBody,
  CardHeader,
  Tabs,
} from "../design";
import { post } from "../api";
import { useAction, useBlobUrl, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useLocation, useNavigate } from "../router";
import { EvidenceChip, GoButton, LoadError, PageSkeleton, RouteLink } from "../ui";
import type { EvidenceDetail, EvidenceView, PortfolioModel } from "../models";
import { CriteriaEditor } from "../f6/CriteriaEditor";

const FILTERS = ["all", "waiting", "accepted", "returned", "draft"] as const;

export function EvidenceTab() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const go = useNavigate();
  const loc = useLocation();
  const status = loc.query.get("status") ?? "all";
  const unit = loc.query.get("unit") ?? "";
  const [q, setQ] = useState(loc.query.get("q") ?? "");
  const [view, setView] = useState<"grid" | "list">("grid");
  const qs = new URLSearchParams();
  if (status !== "all") qs.set("status", status);
  if (unit) qs.set("unit", unit);
  if (q.trim().length > 1) qs.set("q", q.trim());
  const r = useResource<PortfolioModel>("/portfolio" + (qs.toString() ? "?" + qs : ""));
  const setParam = (k: string, v: string) => {
    const n = new URLSearchParams(loc.query);
    if (v && v !== "all") n.set(k, v);
    else n.delete(k);
    go("/portfolio" + (n.toString() ? "?" + n : ""), { replace: true });
  };
  const m = r.data;
  return (
    <div>
      {r.error ? (
        <LoadError error={r.error} onRetry={r.reload} titleKey="portfolio.error.title" />
      ) : null}
      {!r.error && !m ? <PageSkeleton /> : null}
      {m ? (
        <>
          <div className="poe-filterbar" role="group" aria-label={t("portfolio.filter_label")}>
            <div className="poe-segment" role="radiogroup" aria-label={t("portfolio.filter_label")}>
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={status === f}
                  className={status === f ? "is-on" : ""}
                  onClick={() => setParam("status", f)}
                >
                  {t(`portfolio.filter.${f}` as Key)}
                  <span className="poe-segment__n">{m.counts[f] ?? 0}</span>
                </button>
              ))}
            </div>
            <div className="poe-filterbar__fields">
              <TextField
                label={t("portfolio.search")}
                hideLabel
                value={q}
                onChange={setQ}
                placeholder={t("portfolio.search")}
                type="search"
              />
              <Select
                label={t("portfolio.unit_label")}
                hideLabel
                value={unit}
                onChange={(v) => setParam("unit", v)}
                options={[
                  { value: "", label: t("portfolio.unit_all") },
                  ...m.units.map((u) => ({ value: u.id, label: `${u.code} ${u.title}` })),
                ]}
              />
              <div className="poe-segment" role="radiogroup" aria-label="View">
                <button
                  type="button"
                  role="radio"
                  aria-checked={view === "grid"}
                  className={view === "grid" ? "is-on" : ""}
                  onClick={() => setView("grid")}
                  aria-label={t("portfolio.view_grid")}
                >
                  <Icon name="grid" size={18} />
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={view === "list"}
                  className={view === "list" ? "is-on" : ""}
                  onClick={() => setView("list")}
                  aria-label={t("portfolio.view_list")}
                >
                  <Icon name="list" size={18} />
                </button>
              </div>
            </div>
          </div>
          {m.items.length === 0 ? (
            m.counts.all === 0 ? (
              <EmptyState
                illustration="portfolio"
                title={t("portfolio.empty.title")}
                description={t("portfolio.empty.body")}
                action={
                  <GoButton href="/evidence/new" variant="primary" leadingIcon="camera">
                    {t("portfolio.add")}
                  </GoButton>
                }
              />
            ) : (
              <EmptyState
                illustration="measuring"
                title={t("portfolio.empty_filtered.title")}
                description={t("portfolio.empty_filtered.body")}
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQ("");
                      go("/portfolio", { replace: true });
                    }}
                  >
                    {t("portfolio.filter.all")}
                  </Button>
                }
              />
            )
          ) : view === "grid" ? (
            <ul className="poe-grid poe-grid--cards" role="list">
              {m.items.map((e) => (
                <li key={e.id}>
                  <EvidenceCard e={e} />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="poe-evlist" role="list">
              {m.items.map((e) => (
                <li key={e.id}>
                  <RouteLink href={`/evidence/${e.id}`} className="poe-evlist__row">
                    <Icon
                      name={
                        e.kind === "image"
                          ? "image"
                          : e.kind === "video"
                            ? "video"
                            : e.kind === "audio"
                              ? "mic"
                              : "file"
                      }
                      size={22}
                    />
                    <span className="poe-evlist__title">{e.title}</span>
                    <span className="poe-muted">
                      {e.criteria.map((k) => k.code).join(", ") || t("portfolio.no_criteria")}
                    </span>
                    <span className="poe-muted">
                      {formatDate(e.submittedAt ?? e.collectedAt, locale, timeZone)}
                    </span>
                    <EvidenceChip status={e.status} />
                  </RouteLink>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}

function EvidenceCard({ e }: { e: EvidenceView }) {
  const t = useT();
  const src = useBlobUrl(e.kind === "image" ? e.thumb : null);
  const go = useNavigate();
  const { locale, timeZone } = useDesign();
  return (
    <EvidenceThumb
      kind={e.kind}
      src={src ?? undefined}
      alt={e.altText ?? e.title}
      title={e.title}
      href={`/evidence/${e.id}`}
      onClick={(ev: any) => {
        ev.preventDefault();
        go(`/evidence/${e.id}`);
      }}
      status={
        e.status === "accepted"
          ? "accepted"
          : e.status === "returned"
            ? "returned"
            : e.status === "draft"
              ? "draft"
              : e.status === "waiting"
                ? "waiting"
                : "neutral"
      }
      caption={`${e.criteria.length ? t("portfolio.criteria_count", { count: e.criteria.length }) : t("portfolio.no_criteria")} · ${formatDate(e.submittedAt ?? e.collectedAt, locale, timeZone)}`}
    />
  );
}

export function EvidencePage({ id }: { id: string }) {
  const t = useT();
  const toast = useToast();
  const go = useNavigate();
  const { locale, timeZone } = useDesign();
  const r = useResource<EvidenceDetail>(`/evidence/${id}`);
  const [confirm, setConfirm] = useState(false);
  const [why, setWhy] = useState("");
  const withdraw = useAction(async () => {
    await post(`/evidence/${id}/withdraw`, { reason: why });
    return true;
  });
  const e = r.data;
  const media = useBlobUrl(e?.file);
  const doWithdraw = async () => {
    const ok = await withdraw.run();
    if (ok) {
      setConfirm(false);
      toast.toast({ title: t("evidence.withdrawn_toast"), tone: "success" });
      r.reload();
    }
  };
  if (r.error)
    return <LoadError error={r.error} onRetry={r.reload} titleKey="evidence.error.title" />;
  if (!e) return <PageSkeleton />;
  return (
    <div className="poe-page">
      <PageHeader
        title={e.title}
        breadcrumb={[{ label: t("nav.portfolio"), href: "/portfolio" }, { label: e.title }]}
        onNavigate={go}
        purpose={
          <>
            <EvidenceChip status={e.status} />{" "}
            <span className="poe-muted">
              {t("evidence.added", {
                date: formatDate(e.submittedAt ?? e.collectedAt, locale, timeZone),
              })}
            </span>
          </>
        }
        primaryAction={
          e.canFix ? (
            <GoButton href={`/evidence/new?fix=${e.id}`} variant="primary" leadingIcon="camera">
              {t("evidence.fix")}
            </GoButton>
          ) : undefined
        }
        secondaryActions={
          e.canWithdraw ? (
            <Button variant="destructive-outline" onClick={() => setConfirm(true)}>
              {t("evidence.withdraw")}
            </Button>
          ) : undefined
        }
      />
      {e.status === "returned" ? (
        <InlineAlert
          tone="warning"
          title={t("evidence.returned_title")}
          action={
            <GoButton href={`/evidence/new?fix=${e.id}`} variant="secondary" size="S">
              {t("evidence.fix")}
            </GoButton>
          }
        >
          {e.returnReason ? `${e.returnReason} ` : ""}
          {t("evidence.returned_next")}
        </InlineAlert>
      ) : null}
      {e.qualityWarning ? (
        <InlineAlert tone="info">{t("evidence.quality_warning")}</InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--main">
        <Card>
          <CardBody>
            <div className="poe-preview">
              {media && e.kind === "image" ? (
                <img src={media} alt={e.altText ?? e.title} className="poe-preview__img" />
              ) : media && e.kind === "video" ? (
                <video src={media} controls className="poe-preview__img" />
              ) : media && e.kind === "audio" ? (
                <audio src={media} controls />
              ) : (
                <div className="poe-preview__none">
                  <Icon name="file" size={40} />
                  <span>{t("evidence.no_preview")}</span>
                </div>
              )}
            </div>
            {e.file ? (
              <p>
                <a
                  className="poe-textlink"
                  href={media ?? undefined}
                  download={e.title}
                  aria-disabled={!media}
                >
                  <Icon name="download" size={16} /> {t("evidence.download")}
                </a>
              </p>
            ) : null}
            {e.simulated ? <InlineAlert tone="info">{t("evidence.simulated")}</InlineAlert> : null}
          </CardBody>
        </Card>
        <div className="poe-stack-v">
          <Card>
            <CardHeader title={t("evidence.criteria")} level={2} />
            <CardBody>
              {e.criteria.length ? (
                <ul className="poe-criteria" role="list">
                  {e.criteria.map((k) => (
                    <li key={k.id}>
                      <strong>{k.code}</strong> {k.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="poe-muted">{t("portfolio.no_criteria")}</p>
              )}
              {e.canTag ? (
                <CriteriaEditor evidenceId={e.id} current={e.criteria} onSaved={r.reload} />
              ) : (
                <p className="poe-muted">{t("pf.criteria.locked")}</p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <KeyValueList
                items={[
                  { label: t("evidence.shows"), value: e.altText ?? "—" },
                  { label: t("evidence.contribution"), value: e.contribution ?? "—" },
                  { label: t("evidence.reflection"), value: e.reflection?.text ?? "—" },
                  {
                    label: "Type",
                    value: `${t(`kind.${e.kind}` as Key)} · ${formatBytes(e.sizeBytes, locale)}`,
                  },
                ]}
              />
            </CardBody>
          </Card>
        </div>
      </div>
      <Card>
        <CardHeader title={t("evidence.feedback")} level={2} />
        <CardBody>
          {e.history.length ? (
            <Timeline
              items={e.history.map((h) => ({
                id: h.id,
                time: h.at,
                title: h.from ?? "",
                body: (
                  <>
                    <p>{h.text}</p>
                    {h.nextStep ? (
                      <p>
                        <strong>{t("feedback.next_step")}:</strong> {h.nextStep}
                      </p>
                    ) : null}
                    {h.reply ? (
                      <p className="poe-muted">
                        {t("feedback.your_reply")}: {h.reply}
                      </p>
                    ) : null}
                  </>
                ),
                icon: "feedback",
              }))}
            />
          ) : (
            <p className="poe-muted">{t("evidence.history_empty")}</p>
          )}
        </CardBody>
      </Card>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={doWithdraw}
        title={t("evidence.withdraw_title")}
        consequence={t("evidence.withdraw_body")}
        confirmLabel={t("evidence.withdraw_confirm")}
        destructive
        loading={withdraw.busy}
      >
        <TextArea
          label={t("evidence.withdraw_why")}
          value={why}
          onChange={setWhy}
          rows={3}
          optional
        />
        {withdraw.error ? (
          <InlineAlert tone="danger" live title={withdraw.error.title}>
            {withdraw.error.why} {withdraw.error.next}
          </InlineAlert>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
void useMemo;
void Tabs;

/** Kept for older imports; the Portfolio button now opens the hub page. */
export { EvidenceTab as PortfolioPage };
