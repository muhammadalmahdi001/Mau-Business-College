import { useState } from "react";
import {
  Accordion,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  RadioGroup,
  Select,
  StatusChip,
  Tabs,
  TextArea,
  Timeline,
  useToast,
} from "../design";
import { post } from "../api";
import { useAction, useBlobUrl, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton, CriterionChip, EvidenceChip } from "../ui";
import { useDueLabel, useFmtDate } from "../staff-ui";
import { HandoverDialog } from "./queue";
import { useNavigate } from "../router";
import type { ReviewCriterion, ReviewEvidence, ReviewModel } from "../staff-models";

type Mode = "accept" | "return" | "reject";
const ErrorBox = ({ e }: { e: { title: string; why: string; next: string } | null }) =>
  e ? (
    <InlineAlert tone="danger" title={e.title} live>
      {e.why} {e.next}
    </InlineAlert>
  ) : null;

/* ------------------------------------------------------------------ evidence */
function Picture({ e, onOpen }: { e: ReviewEvidence; onOpen: () => void }) {
  const t = useT();
  const src = useBlobUrl(e.kind === "image" ? e.file : null);
  return (
    <button
      type="button"
      className="poe-evrow__pic"
      onClick={onOpen}
      aria-label={`${t("review.ev.view")}: ${e.title}`}
    >
      {src ? (
        <img src={src} alt={e.altText ?? e.title} />
      ) : (
        <span>{e.kind === "image" ? t("review.ev.loading") : e.kind}</span>
      )}
    </button>
  );
}

function Viewer({ e, onClose }: { e: ReviewEvidence | null; onClose: () => void }) {
  const t = useT();
  const src = useBlobUrl(e?.file ?? null);
  return (
    <Dialog
      open={!!e}
      onClose={onClose}
      title={e?.title ?? ""}
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t("review.ev.close")}
        </Button>
      }
    >
      {e ? (
        <div className="poe-stack-v">
          <div className="poe-viewer">
            {!src ? (
              <p className="poe-muted">{t("review.ev.loading")}</p>
            ) : e.kind === "image" ? (
              <img src={src} alt={e.altText ?? e.title} />
            ) : e.kind === "video" ? (
              <video src={src} controls />
            ) : e.kind === "audio" ? (
              <audio src={src} controls />
            ) : (
              <p className="poe-muted">{t("review.ev.no_preview")}</p>
            )}
          </div>
          {e.altText ? (
            <p>
              <strong>{t("review.ev.alt")}:</strong> {e.altText}
            </p>
          ) : null}
          {e.contribution ? (
            <p>
              <strong>{t("review.ev.contribution")}:</strong> {e.contribution}
            </p>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}

function EvidenceAction({
  e,
  mode,
  m,
  onClose,
  onDone,
}: {
  e: ReviewEvidence;
  mode: Mode;
  m: ReviewModel;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [checks, setChecks] = useState({
    valid: false,
    sufficient: false,
    authentic: false,
    current: false,
  });
  const [comment, setComment] = useState("");
  const [code, setCode] = useState(mode === "return" ? m.returnReasons[0] : m.rejectReasons[0]);
  const [reason, setReason] = useState("");
  const [next, setNext] = useState("");
  const [critical, setCritical] = useState(false);
  const act = useAction(async () =>
    post(
      `/review/evidence/${e.id}/decide`,
      mode === "accept"
        ? { action: "accept", checks, comment }
        : mode === "return"
          ? { action: "return", reasonCode: code, reason, nextStep: next }
          : { action: "reject", reasonCode: code, reason, critical },
    ),
  );
  const all = checks.valid && checks.sufficient && checks.authentic && checks.current;
  const ok =
    mode === "accept"
      ? all
      : mode === "return"
        ? reason.trim().length >= 10 && next.trim().length >= 5
        : reason.trim().length >= 10;
  const submit = async () => {
    const r = await act.run();
    if (!r) return;
    toast({
      title: t(
        `act.${mode === "accept" ? "accepted" : mode === "return" ? "returned" : "rejected"}` as Key,
      ),
      message: e.title,
      tone: "success",
    });
    onDone();
    onClose();
  };
  const title = t(`act.${mode}.title` as Key);
  const confirm = t(`act.${mode}.confirm` as Key);
  const reasons = (mode === "return" ? m.returnReasons : m.rejectReasons).map((v) => ({
    value: v,
    label: t(`reason.${v}` as Key),
  }));
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={t(`act.${mode}.purpose` as Key)}
      tone={mode === "reject" ? "destructive" : "default"}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant={mode === "reject" ? "destructive" : "primary"}
            onClick={submit}
            loading={act.busy}
            disabled={!ok}
          >
            {confirm}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <p>
          <strong>{e.title}</strong>
        </p>
        {mode === "accept" ? (
          <>
            <div className="poe-checks">
              {(["valid", "sufficient", "authentic", "current"] as const).map((k) => (
                <Checkbox
                  key={k}
                  label={t(`act.accept.${k}` as Key)}
                  checked={checks[k]}
                  onChange={(v) => setChecks({ ...checks, [k]: v })}
                />
              ))}
            </div>
            {!all ? <p className="poe-muted">{t("act.accept.checks_needed")}</p> : null}
            {e.criteria.length ? (
              <p className="poe-muted">
                {t("review.ev.mapped")}: {e.criteria.map((c) => c.code).join(", ")}
              </p>
            ) : null}
            <TextArea
              label={t("act.accept.comment")}
              optional
              value={comment}
              onChange={setComment}
              rows={2}
            />
          </>
        ) : (
          <>
            <Select
              label={t(`act.${mode}.reason_code` as Key)}
              value={code}
              onChange={setCode}
              options={reasons}
              width="full"
            />
            <TextArea
              label={t(`act.${mode}.reason` as Key)}
              help={mode === "return" ? t("act.return.reason_help") : undefined}
              value={reason}
              onChange={setReason}
              rows={3}
              required
            />
            {mode === "return" ? (
              <TextArea
                label={t("act.return.next")}
                help={t("act.return.next_help")}
                value={next}
                onChange={setNext}
                rows={2}
                required
              />
            ) : (
              <Checkbox
                label={t("act.reject.critical")}
                help={t("act.reject.critical_help")}
                checked={critical}
                onChange={setCritical}
              />
            )}
          </>
        )}
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

function EvidenceTab({ m, reload }: { m: ReviewModel; reload: () => void }) {
  const t = useT();
  const fmt = useFmtDate();
  const [view, setView] = useState<ReviewEvidence | null>(null);
  const [act, setAct] = useState<{ e: ReviewEvidence; mode: Mode } | null>(null);
  if (!m.evidence.length)
    return <EmptyState illustration="workshop" title={t("review.ev.empty")} compact />;
  return (
    <div className="poe-evlist2">
      {m.evidence.map((e) => (
        <article className="poe-evrow" key={e.id} aria-label={e.title}>
          <Picture e={e} onOpen={() => setView(e)} />
          <div className="poe-evrow__body">
            <div className="poe-row poe-row--between">
              <h3 className="poe-evrow__title">{e.title}</h3>
              <EvidenceChip status={e.status} />
            </div>
            <div className="poe-evrow__meta">
              {t("review.ev.collected", { date: fmt(e.collectedAt) })}
              {e.version > 1 ? ` · ${t("review.ev.version", { n: e.version })}` : ""}
              {e.scan === "clean"
                ? ` · ${t("review.ev.scan_ok")}`
                : e.scan
                  ? ` · ${t("review.ev.scan_bad")}`
                  : ""}
            </div>
            {e.criteria.length ? (
              <div className="poe-chips">
                <span className="poe-evrow__meta">{t("review.ev.mapped")}</span>
                {e.criteria.map((c) => (
                  <span key={c.id} className="poe-codechip" title={c.text}>
                    {c.code}
                  </span>
                ))}
              </div>
            ) : null}
            {e.contribution ? (
              <p className="poe-evrow__meta">
                <strong>{t("review.ev.contribution")}:</strong> {e.contribution}
              </p>
            ) : null}
            <div className="poe-evrow__actions">
              <Button size="S" variant="secondary" leadingIcon="eye" onClick={() => setView(e)}>
                {t("review.ev.view")}
              </Button>
              {e.canAct ? (
                <>
                  <Button
                    size="S"
                    variant="primary"
                    leadingIcon="check"
                    onClick={() => setAct({ e, mode: "accept" })}
                  >
                    {t("review.ev.accept")}
                  </Button>
                  <Button
                    size="S"
                    variant="secondary"
                    leadingIcon="refresh"
                    onClick={() => setAct({ e, mode: "return" })}
                  >
                    {t("review.ev.return")}
                  </Button>
                  <Button
                    size="S"
                    variant="destructive-outline"
                    leadingIcon="x"
                    onClick={() => setAct({ e, mode: "reject" })}
                  >
                    {t("review.ev.reject")}
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </article>
      ))}
      <Viewer e={view} onClose={() => setView(null)} />
      {act ? (
        <EvidenceAction
          key={act.e.id + act.mode}
          e={act.e}
          mode={act.mode}
          m={m}
          onClose={() => setAct(null)}
          onDone={reload}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ criteria and decisions */
function DecisionDialog({
  crit,
  m,
  onClose,
  onDone,
}: {
  crit: ReviewCriterion;
  m: ReviewModel;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const changing = !!crit.decision;
  const [outcome, setOutcome] = useState(crit.decision?.outcome ?? m.outcomes[0]?.value ?? "");
  const [why, setWhy] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction(async () =>
    post(
      "/review/decisions",
      changing
        ? {
            portfolioId: m.portfolio.id,
            decisionId: crit.decision!.id,
            outcome,
            rationale: why,
            reason,
          }
        : { portfolioId: m.portfolio.id, criterionId: crit.id, outcome, rationale: why },
    ),
  );
  const ok = !!outcome && why.trim().length >= 10 && (!changing || reason.trim().length >= 5);
  const save = async () => {
    const r = await act.run();
    if (!r) return;
    toast({
      title: t(changing ? "decide.changed" : "decide.saved"),
      message: crit.code,
      tone: "success",
    });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(changing ? "decide.change_title" : "decide.title", { code: crit.code })}
      description={crit.text}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={act.busy} disabled={!ok}>
            {t("decide.confirm")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        {!crit.acceptedIds.length ? (
          <InlineAlert tone="warning">{t("decide.warn_no_evidence")}</InlineAlert>
        ) : (
          <p className="poe-muted">{t("crit.accepted_n", { count: crit.acceptedIds.length })}</p>
        )}
        <RadioGroup
          legend={t("decide.outcome")}
          value={outcome}
          onChange={setOutcome}
          options={m.outcomes.map((o) => ({ value: o.value, label: o.label }))}
        />
        <TextArea
          label={t("decide.rationale")}
          help={t("decide.rationale_help")}
          value={why}
          onChange={setWhy}
          rows={3}
          required
        />
        {changing ? (
          <TextArea
            label={t("decide.reason")}
            help={t("decide.reason_help")}
            value={reason}
            onChange={setReason}
            rows={2}
            required
          />
        ) : (
          <p className="poe-muted">{t("decide.final_note")}</p>
        )}
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

function CriteriaTab({ m, reload }: { m: ReviewModel; reload: () => void }) {
  const t = useT();
  const fmt = useFmtDate();
  const [dec, setDec] = useState<ReviewCriterion | null>(null);
  const label = (v: string) => m.outcomes.find((o) => o.value === v)?.label ?? v;
  if (!m.units.length) return <EmptyState title={t("crit.empty")} compact />;
  return (
    <>
      <Accordion
        defaultOpen={m.units.map((u) => u.id)}
        items={m.units.map((u) => ({
          id: u.id,
          title: `${u.code ? u.code + " · " : ""}${u.title}`,
          meta: t("crit.unit_progress", {
            decided: u.criteria.filter((c) => c.decision).length,
            total: u.criteria.length,
          }),
          content: (
            <div>
              {u.criteria.map((c) => (
                <div className="poe-critrow" key={c.id}>
                  <span className="poe-critrow__code">{c.code}</span>
                  <span className="poe-critrow__text">
                    <span>{c.text}</span>
                    <span className="poe-chips">
                      <CriterionChip status={c.state} />
                      <span className="poe-critrow__sub">
                        {c.acceptedIds.length
                          ? t("crit.accepted_n", { count: c.acceptedIds.length })
                          : t("crit.no_evidence")}
                      </span>
                    </span>
                    {c.decision ? (
                      <span className="poe-critrow__sub">
                        <StatusChip
                          type={
                            m.outcomes.find((o) => o.value === c.decision!.outcome)?.competent ===
                            false
                              ? "returned"
                              : "accepted"
                          }
                          label={label(c.decision.outcome)}
                          size="sm"
                        />{" "}
                        {c.decision.decidedBy ?? ""}, {fmt(c.decision.decidedAt)}
                        {c.decision.revision > 1
                          ? ` · ${t("crit.revision", { n: c.decision.revision })}`
                          : ""}
                        {c.decision.rationale ? ` — ${c.decision.rationale}` : ""}
                      </span>
                    ) : null}
                  </span>
                  {m.canDecide ? (
                    <Button
                      size="S"
                      variant={c.decision ? "tertiary" : "secondary"}
                      onClick={() => setDec(c)}
                    >
                      {t(c.decision ? "crit.change" : "crit.decide")}
                    </Button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
            </div>
          ),
        }))}
      />
      {dec ? (
        <DecisionDialog
          key={dec.id}
          crit={dec}
          m={m}
          onClose={() => setDec(null)}
          onDone={reload}
        />
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ feedback, history, return */
function FeedbackTab({ m, reload }: { m: ReviewModel; reload: () => void }) {
  const t = useT();
  const { toast } = useToast();
  const fmt = useFmtDate();
  const [text, setText] = useState("");
  const [next, setNext] = useState("");
  const act = useAction(async () =>
    post(`/review/portfolios/${m.portfolio.id}/feedback`, { text, nextStep: next }),
  );
  const send = async () => {
    const r = await act.run();
    if (!r) return;
    toast({ title: t("fb.sent"), tone: "success" });
    setText("");
    setNext("");
    reload();
  };
  return (
    <div className="poe-stack-v">
      {m.feedback.length ? (
        m.feedback.map((f) => (
          <div className="poe-fbitem" key={f.id}>
            <p>{f.text}</p>
            <p className="poe-muted">{f.nextStep}</p>
            <p className="poe-evrow__meta">
              {t("fb.from", { name: f.from ?? "", date: fmt(f.givenAt) })} ·{" "}
              {f.acknowledged ? t("fb.read") : t("fb.unread")}
            </p>
            {f.reply ? <p className="poe-evrow__meta">{t("fb.reply", { text: f.reply })}</p> : null}
          </div>
        ))
      ) : (
        <p className="poe-muted">{t("fb.empty")}</p>
      )}
      {m.canDecide || m.portfolio.assessor.id ? (
        <div className="poe-stack-v">
          <h3 className="poe-h3">{t("fb.new")}</h3>
          <TextArea
            label={t("fb.text")}
            help={t("fb.text_help")}
            value={text}
            onChange={setText}
            rows={3}
          />
          <TextArea label={t("fb.next")} value={next} onChange={setNext} rows={2} />
          <ErrorBox e={act.error} />
          <div>
            <Button
              variant="secondary"
              leadingIcon="send"
              onClick={send}
              loading={act.busy}
              disabled={text.trim().length < 10 || next.trim().length < 5}
            >
              {t("fb.send")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function HistoryTab({ m }: { m: ReviewModel }) {
  const t = useT();
  const code = (id: string | null) =>
    m.units.flatMap((u) => u.criteria).find((c) => c.id === id)?.code ?? "";
  if (!m.decisions.length) return <p className="poe-muted">{t("hist.empty")}</p>;
  return (
    <Timeline
      items={[...m.decisions].reverse().map((d) => ({
        id: d.id,
        time: d.decidedAt,
        tone: d.status === "corrected" ? ("warning" as const) : ("success" as const),
        title: `${code(d.criterionId)} · ${m.outcomes.find((o) => o.value === d.outcome)?.label ?? d.outcome}${d.revision > 1 ? ` (${t("crit.revision", { n: d.revision })})` : ""}`,
        body: `${d.decidedBy ?? ""}${d.rationale ? " — " + d.rationale : ""}${d.status === "corrected" ? " · " + t("hist.corrected") : ""}`,
      }))}
    />
  );
}

function ReturnPortfolio({
  m,
  onClose,
  onDone,
}: {
  m: ReviewModel;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const act = useAction(async () =>
    post(`/review/portfolios/${m.portfolio.id}/return`, { reason }),
  );
  const go = async () => {
    const r = await act.run();
    if (!r) return;
    toast({ title: t("ret.done"), tone: "success" });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("ret.title")}
      description={t("ret.purpose")}
      tone="destructive"
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={go}
            loading={act.busy}
            disabled={reason.trim().length < 10}
          >
            {t("ret.confirm")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <TextArea label={t("ret.reason")} value={reason} onChange={setReason} rows={3} required />
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ page */
export function ReviewPage({ id }: { id: string }) {
  const t = useT();
  const go = useNavigate();
  const fmt = useFmtDate();
  const due = useDueLabel();
  const r = useResource<ReviewModel>(`/review/portfolios/${id}`);
  const [tab, setTab] = useState("evidence");
  const [ret, setRet] = useState(false);
  const [move, setMove] = useState(false);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const m = r.data;
  const p = m.portfolio;
  const closed = p.state !== "under_review";
  const isOwner = m.canDecide;
  const meta = [
    p.learner.registrationNo ? t("review.reg", { reg: p.learner.registrationNo }) : null,
    p.submittedAt ? t("review.submitted", { date: fmt(p.submittedAt) }) : null,
    p.dueAt && !closed
      ? t("review.due", {
          when: due(
            p.dueAt,
            Math.max(0, Math.floor((Date.now() - Date.parse(p.dueAt)) / 86_400_000)),
          ),
        })
      : null,
    p.assessor.name ? t("review.assessor", { name: p.assessor.name }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="poe-page">
      <PageHeader
        title={p.learner.name}
        display
        purpose={meta}
        breadcrumb={[{ label: t("review.back"), href: "/" }, { label: p.learner.name }]}
        onNavigate={go}
        secondaryActions={
          <StatusChip
            type={
              p.state === "verified" ? "accepted" : p.state === "returned" ? "returned" : "waiting"
            }
            label={t(`review.state.${p.state}` as Key)}
          />
        }
        primaryAction={
          isOwner ? (
            <>
              <Button variant="secondary" onClick={() => setMove(true)}>
                {t("queue.assign")}
              </Button>
              <Button variant="destructive-outline" onClick={() => setRet(true)}>
                {t("ret.button")}
              </Button>
            </>
          ) : undefined
        }
      />
      {closed ? (
        <InlineAlert tone="info">{t("review.closed")}</InlineAlert>
      ) : !isOwner ? (
        <InlineAlert tone="info">
          {t("review.readonly", { name: p.assessor.name ?? "" })}
        </InlineAlert>
      ) : null}
      <div className="poe-rvstats">
        <div className="poe-rvstat">
          <b>
            {m.summary.decided} / {m.summary.criteria}
          </b>
          <span>{t("review.stat.decided")}</span>
        </div>
        <div className="poe-rvstat">
          <b>
            {m.summary.accepted} / {m.summary.criteria}
          </b>
          <span>{t("review.stat.accepted")}</span>
        </div>
        <div className="poe-rvstat">
          <b>{m.summary.waitingEvidence}</b>
          <span>{t("review.stat.waiting")}</span>
        </div>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        label={t("review.title", { name: p.learner.name })}
        tabs={[
          {
            id: "evidence",
            label: t("review.tab.evidence"),
            count: m.evidence.length,
            content: <EvidenceTab m={m} reload={r.reload} />,
          },
          {
            id: "criteria",
            label: t("review.tab.criteria"),
            count: m.summary.criteria,
            content: <CriteriaTab m={m} reload={r.reload} />,
          },
          {
            id: "feedback",
            label: t("review.tab.feedback"),
            count: m.feedback.length,
            content: <FeedbackTab m={m} reload={r.reload} />,
          },
          {
            id: "history",
            label: t("review.tab.history"),
            count: m.decisions.length,
            content: <HistoryTab m={m} />,
          },
        ]}
      />
      {ret ? <ReturnPortfolio m={m} onClose={() => setRet(false)} onDone={r.reload} /> : null}
      {move ? (
        <HandoverDialog
          open
          portfolioIds={[p.id]}
          onClose={() => setMove(false)}
          onDone={r.reload}
        />
      ) : null}
    </div>
  );
}
