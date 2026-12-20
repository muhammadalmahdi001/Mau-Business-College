import { useEffect, useMemo, useState } from "react";
import "./f8.css";
import {
  Banner,
  Button,
  EmptyState,
  InlineAlert,
  PageHeader,
  ProgressBar,
  StatusChip,
  TextField,
} from "../design";
import { useAction, useResource } from "../data";
import { post } from "../api";
import { useT } from "../i18n/i18n";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import type { QualityQueue, QualityView } from "./models";
import { checkProgress, liveScore } from "./logic";

/** Evidence waiting for a quality check: never checked, checked against an older checklist, or failed. */
export function QualityQueuePage() {
  const t = useT();
  const r = useResource<QualityQueue>("/quality/queue");
  if (r.error)
    return (
      <div className="poe-page f8-page">
        <LoadError error={r.error} onRetry={r.reload} />
      </div>
    );
  if (!r.data)
    return (
      <div className="poe-page f8-page">
        <PageSkeleton />
      </div>
    );
  return (
    <div className="poe-page f8-page">
      <PageHeader title={t("s8.q.title")} purpose={t("s8.q.purpose")} />
      {!r.data.rows.length ? (
        <EmptyState
          illustration="portfolio"
          title={t("s8.q.empty")}
          description={t("s8.q.empty_why")}
        />
      ) : (
        <ul className="f8-rows" role="list">
          {r.data.rows.map((x) => (
            <li key={x.evidenceId} className="f8-row">
              <div className="f8-row__main">
                <RouteLink
                  href={`/quality/${encodeURIComponent(x.evidenceId)}`}
                  className="poe-textlink f8-row__name"
                >
                  {x.title}
                </RouteLink>
                <span className="muted">{x.portfolioId}</span>
              </div>
              <StatusChip
                type={
                  x.reason === "failed"
                    ? "returned"
                    : x.reason === "older_checklist"
                      ? "waiting"
                      : "draft"
                }
                label={t(`s8.q.reason.${x.reason}` as never)}
              />
            </li>
          ))}
        </ul>
      )}
      {r.data.total > r.data.rows.length ? (
        <p className="muted">{t("s8.q.more", { count: r.data.total - r.data.rows.length })}</p>
      ) : null}
    </div>
  );
}

/** The checklist for one piece of evidence. The score updates as questions are answered; the server scores it again on save. */
export function QualityCheckPage({ id }: { id: string }) {
  const t = useT();
  const path = `/quality/evidence/${encodeURIComponent(id)}`;
  const r = useResource<QualityView>(path, [id]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (r.data?.latest && !r.data.stale) {
      setAnswers(r.data.latest.answers);
      setNotes(r.data.latest.notes);
    }
  }, [r.data]);
  const save = useAction(async () => {
    await post(path, { answers, notes });
    r.reload();
  });
  const items = r.data?.checklist?.items ?? [];
  const prog = useMemo(() => checkProgress(items, answers, notes), [items, answers, notes]);
  const live = useMemo(
    () => liveScore(items, answers, r.data?.checklist?.passMarkPct ?? 70),
    [items, answers, r.data],
  );
  if (r.error)
    return (
      <div className="poe-page f8-page">
        <LoadError error={r.error} onRetry={r.reload} />
      </div>
    );
  if (!r.data)
    return (
      <div className="poe-page f8-page">
        <PageSkeleton />
      </div>
    );
  const d = r.data;
  return (
    <div className="poe-page f8-page">
      <PageHeader
        title={t("s8.q.check_title", { title: d.evidence.title })}
        purpose={t("s8.q.check_purpose")}
        breadcrumb={[{ label: t("s8.q.title"), href: "/quality" }, { label: d.evidence.title }]}
      />
      {!d.configured ? (
        <EmptyState
          illustration="tools"
          title={t("s8.q.no_list")}
          description={t("s8.q.no_list_why")}
        />
      ) : (
        <>
          {d.stale ? <Banner tone="warning">{t("s8.q.stale")}</Banner> : null}
          {d.latest ? (
            <InlineAlert
              tone={d.latest.passed ? "success" : "warning"}
              title={t(d.latest.passed ? "s8.q.last_pass" : "s8.q.last_fail", {
                pct: d.latest.score.scorePct,
              })}
            >
              {d.latest.score.reasons.join(" · ")}
            </InlineAlert>
          ) : null}
          <ol className="f8-questions">
            {items.map((it) => (
              <li key={it.id} className="f8-question">
                <fieldset>
                  <legend>
                    <span className="f8-dim">{t(`s8.dim.${it.dimension}` as never)}</span> {it.text}
                    {it.mandatory ? <span className="f8-req"> {t("s8.q.required")}</span> : null}
                  </legend>
                  <div className="f8-choices" role="radiogroup" aria-label={it.text}>
                    {(["yes", "no", ...(it.mandatory ? [] : ["na"])] as const).map((a) => (
                      <label key={a} className={`f8-choice${answers[it.id] === a ? " is-on" : ""}`}>
                        <input
                          type="radio"
                          name={`q-${it.id}`}
                          value={a}
                          checked={answers[it.id] === a}
                          onChange={() => setAnswers({ ...answers, [it.id]: a })}
                        />{" "}
                        {t(`s8.q.${a}` as never)}
                      </label>
                    ))}
                  </div>
                  {answers[it.id] === "no" ? (
                    <TextField
                      label={t("s8.q.why_no")}
                      help={t("s8.q.why_no_help")}
                      value={notes[it.id] ?? ""}
                      maxLength={500}
                      error={prog.missingNotes.includes(it.id) ? t("s8.q.note_needed") : undefined}
                      onChange={(v) => setNotes({ ...notes, [it.id]: v })}
                    />
                  ) : null}
                </fieldset>
              </li>
            ))}
          </ol>
          <div className="f8-scorebar" aria-live="polite">
            <ProgressBar
              value={prog.total ? Math.round((prog.answered / prog.total) * 100) : 0}
              label={t("s8.q.progress", { done: prog.answered, total: prog.total })}
            />
            {live.pct !== null ? (
              <p>
                <strong>{live.pct}%</strong> ·{" "}
                {t("s8.q.pass_mark", { pct: d.checklist!.passMarkPct })} ·{" "}
                {live.wouldPass ? t("s8.q.would_pass") : t("s8.q.would_fail")}
              </p>
            ) : null}
          </div>
          {save.error ? (
            <InlineAlert tone="danger" live title={save.error.title}>
              {save.error.why} {save.error.next}
            </InlineAlert>
          ) : null}
          <div className="f8-actions">
            <Button
              variant="primary"
              disabled={!prog.canSave}
              disabledReason={!prog.canSave ? t("s8.q.cannot_save") : undefined}
              loading={save.busy}
              onClick={() => void save.run()}
            >
              {t("s8.q.save")}
            </Button>
          </div>
          {d.history.length > 1 ? (
            <details>
              <summary>{t("s8.q.history")}</summary>
              <ul>
                {d.history.map((h) => (
                  <li key={h.seq}>
                    #{h.seq} · {new Date(h.at).toLocaleString()} · {h.score.scorePct}% ·{" "}
                    {h.passed ? t("s8.q.yes") : t("s8.q.no")}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
