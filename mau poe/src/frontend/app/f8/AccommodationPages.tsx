import { useState } from "react";
import "./f8.css";
import {
  Button,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  Select,
  StatusChip,
  TextArea,
  TextField,
} from "../design";
import { useAction, useResource } from "../data";
import { post } from "../api";
import { useT } from "../i18n/i18n";
import { LoadError, PageSkeleton } from "../ui";
import type { AccMine, AccRequest } from "./models";

const TONE: Record<AccRequest["status"], "submitted" | "accepted" | "returned" | "neutral"> = {
  pending: "submitted",
  approved: "accepted",
  declined: "returned",
  cancelled: "neutral",
};

/** A learner asks for an adjustment (extra time, another format) and sees what was decided. The competency standard never changes. */
export function AccommodationsPage() {
  const t = useT();
  const r = useResource<AccMine>("/accommodations/mine");
  const [asking, setAsking] = useState<string | null>(null);
  const cancel = useAction(async (id: string) => {
    await post(`/accommodations/requests/${id}/cancel`);
    r.reload();
  });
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
      <PageHeader title={t("s8.acc.title")} purpose={t("s8.acc.purpose")} />
      <InlineAlert tone="info">{t("s8.acc.standard_unchanged")}</InlineAlert>
      {d.due.extraDays > 0 ? (
        <InlineAlert tone="success" title={t("s8.acc.extra_title", { days: d.due.extraDays })}>
          {t("s8.acc.extra_why", {
            due: d.due.dueAt ? new Date(d.due.dueAt).toLocaleDateString() : "",
            was: d.due.originalDueAt ? new Date(d.due.originalDueAt).toLocaleDateString() : "",
          })}
        </InlineAlert>
      ) : null}
      {!d.configured ? (
        <EmptyState
          illustration="tools"
          title={t("s8.acc.not_set_up")}
          description={t("s8.acc.not_set_up_why")}
        />
      ) : (
        <section aria-labelledby="acc-opts">
          <h2 id="acc-opts">{t("s8.acc.available")}</h2>
          <ul className="f8-rows" role="list">
            {d.options.map((o) => (
              <li key={o.key} className="f8-row">
                <div className="f8-row__main">
                  <strong>{o.label}</strong>
                  {o.maxExtraTimePct ? (
                    <span className="muted">{t("s8.acc.up_to", { pct: o.maxExtraTimePct })}</span>
                  ) : null}
                </div>
                <Button
                  variant="secondary"
                  size="S"
                  disabled={o.taken}
                  disabledReason={o.taken ? t("s8.acc.already") : undefined}
                  onClick={() => setAsking(o.key)}
                >
                  {t("s8.acc.ask")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="acc-mine">
        <h2 id="acc-mine">{t("s8.acc.your_requests")}</h2>
        {!d.requests.length ? (
          <p className="muted">{t("s8.acc.none")}</p>
        ) : (
          <ul className="f8-rows" role="list">
            {d.requests.map((q) => (
              <li key={q.id} className="f8-row">
                <div className="f8-row__main">
                  <strong>{q.optionLabel}</strong>
                  <span className="muted">{q.reason}</span>
                  {q.decisionNote ? <span className="muted">“{q.decisionNote}”</span> : null}
                </div>
                <div className="f8-row__state">
                  <StatusChip
                    type={TONE[q.status]}
                    label={t(`s8.acc.status.${q.status}` as never)}
                  />
                  {q.status === "pending" ? (
                    <Button
                      variant="tertiary"
                      size="S"
                      loading={cancel.busy}
                      onClick={() => void cancel.run(q.id)}
                    >
                      {t("s8.acc.cancel")}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {asking ? (
        <AskDialog
          option={d.options.find((o) => o.key === asking)!}
          onClose={() => setAsking(null)}
          onDone={() => {
            setAsking(null);
            r.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function AskDialog({
  option,
  onClose,
  onDone,
}: {
  option: AccMine["options"][number];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [pct, setPct] = useState(
    option.defaultExtraTimePct ? String(option.defaultExtraTimePct) : "",
  );
  const act = useAction(async () => {
    await post("/accommodations/request", {
      optionKey: option.key,
      reason,
      extraTimePct: option.maxExtraTimePct && pct ? Number(pct) : undefined,
    });
    onDone();
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("s8.acc.ask_title", { what: option.label })}
      description={t("s8.acc.ask_help")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={reason.trim().length < 10}
            loading={act.busy}
            onClick={() => void act.run()}
          >
            {t("s8.acc.send")}
          </Button>
        </>
      }
    >
      {option.maxExtraTimePct ? (
        <TextField
          label={t("s8.acc.how_much")}
          type="number"
          width="sm"
          suffix="%"
          help={t("s8.acc.up_to", { pct: option.maxExtraTimePct })}
          value={pct}
          onChange={setPct}
        />
      ) : null}
      <TextArea
        label={t("s8.acc.why")}
        help={t("s8.acc.why_help")}
        rows={4}
        maxLength={1000}
        required
        value={reason}
        onChange={(x: string) => setReason(x)}
      />
      {act.error ? (
        <InlineAlert tone="danger" live title={act.error.title}>
          {act.error.why} {act.error.next}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}

/** Coordinators decide requests. A decline always carries a reason the learner can read. */
export function AccommodationRequestsPage() {
  const t = useT();
  const r = useResource<{ requests: AccRequest[] }>("/accommodations/queue");
  const [open, setOpen] = useState<{ r: AccRequest; approve: boolean } | null>(null);
  const [filter, setFilter] = useState("pending");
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
  const rows = r.data.requests.filter((q) => filter === "all" || q.status === filter);
  return (
    <div className="poe-page f8-page">
      <PageHeader title={t("s8.req.title")} purpose={t("s8.req.purpose")} />
      <Select
        label={t("s8.req.show")}
        width="sm"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "pending", label: t("s8.acc.status.pending") },
          { value: "approved", label: t("s8.acc.status.approved") },
          { value: "declined", label: t("s8.acc.status.declined") },
          { value: "all", label: t("s8.req.all") },
        ]}
      />
      {!rows.length ? (
        <EmptyState illustration="portfolio" title={t("s8.req.empty")} description="" />
      ) : (
        <ul className="f8-rows" role="list">
          {rows.map((q) => (
            <li key={q.id} className="f8-row">
              <div className="f8-row__main">
                <strong>{q.learnerName ?? q.learnerId}</strong>{" "}
                <span>
                  {q.optionLabel}
                  {q.requestedExtraTimePct ? ` · ${q.requestedExtraTimePct}%` : ""}
                </span>
                <span className="muted">{q.reason}</span>
              </div>
              <div className="f8-row__state">
                <StatusChip type={TONE[q.status]} label={t(`s8.acc.status.${q.status}` as never)} />
                {q.status === "pending" ? (
                  <>
                    <Button
                      variant="primary"
                      size="S"
                      onClick={() => setOpen({ r: q, approve: true })}
                    >
                      {t("s8.req.approve")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="S"
                      onClick={() => setOpen({ r: q, approve: false })}
                    >
                      {t("s8.req.decline")}
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <DecideDialog
          q={open.r}
          approve={open.approve}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            r.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function DecideDialog({
  q,
  approve,
  onClose,
  onDone,
}: {
  q: AccRequest;
  approve: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  const [pct, setPct] = useState(q.requestedExtraTimePct ? String(q.requestedExtraTimePct) : "");
  const act = useAction(async () => {
    await post(`/accommodations/requests/${q.id}/decide`, {
      approve,
      note,
      extraTimePct: approve && pct ? Number(pct) : undefined,
    });
    onDone();
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(approve ? "s8.req.approve_title" : "s8.req.decline_title", {
        name: q.learnerName ?? q.learnerId,
      })}
      description={q.reason}
      tone={approve ? "default" : "destructive"}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant={approve ? "primary" : "destructive"}
            disabled={!approve && note.trim().length < 5}
            loading={act.busy}
            onClick={() => void act.run()}
          >
            {t(approve ? "s8.req.approve" : "s8.req.decline")}
          </Button>
        </>
      }
    >
      {approve && q.kind === "extra_time" ? (
        <TextField
          label={t("s8.acc.how_much")}
          type="number"
          width="sm"
          suffix="%"
          value={pct}
          onChange={setPct}
        />
      ) : null}
      <TextArea
        label={t(approve ? "s8.note" : "s8.reason")}
        rows={3}
        maxLength={500}
        required={!approve}
        value={note}
        onChange={(x: string) => setNote(x)}
      />
      {act.error ? (
        <InlineAlert tone="danger" live title={act.error.title}>
          {act.error.why} {act.error.next}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}
