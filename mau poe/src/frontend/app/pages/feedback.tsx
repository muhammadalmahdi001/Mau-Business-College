import { useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  InlineAlert,
  PageHeader,
  StatusChip,
  Tabs,
  TextArea,
  formatDate,
  useDesign,
  useToast,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useLocation } from "../router";
import { useSession } from "../session";
import { GoButton, LoadError, PageSkeleton, RouteLink } from "../ui";
import type { FeedbackItem, FeedbackModel } from "../models";

function FeedbackCard({ f, onDone }: { f: FeedbackItem; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const { locale, timeZone } = useDesign();
  const { refresh } = useSession();
  const [reply, setReply] = useState("");
  const ack = useAction(async () => {
    await post(`/feedback/${f.id}/acknowledge`, { reply: reply.trim() || undefined });
    return true;
  });
  return (
    <Card id={f.id}>
      <CardHeader
        title={f.from ? t("feedback.from", { name: f.from }) : t("feedback.title")}
        level={3}
        action={
          f.acknowledged ? (
            <StatusChip type="info" label={t("feedback.read")} size="sm" />
          ) : (
            <Badge tone="accent">{t("common.view")}</Badge>
          )
        }
      />
      <CardBody>
        <p className="poe-muted">
          {formatDate(f.at, locale, timeZone)}
          {f.evidence ? (
            <>
              {" "}
              ·{" "}
              <RouteLink href={`/evidence/${f.evidence.id}`}>
                {t("feedback.about", { title: f.evidence.title })}
              </RouteLink>
            </>
          ) : null}
          {f.criterion ? ` · ${f.criterion.code}` : ""}
        </p>
        <p className="poe-quote">{f.text}</p>
        {f.nextStep ? (
          <p>
            <strong>{t("feedback.next_step")}:</strong> {f.nextStep}
          </p>
        ) : null}
        {f.acknowledged ? (
          f.reply ? (
            <p className="poe-muted">
              {t("feedback.your_reply")}: {f.reply}
            </p>
          ) : null
        ) : (
          <div className="poe-stack-v">
            <TextArea
              label={t("feedback.reply")}
              help={t("feedback.reply_help")}
              value={reply}
              onChange={setReply}
              rows={2}
              optional
              maxLength={500}
            />
            {ack.error ? (
              <InlineAlert tone="danger" live title={ack.error.title}>
                {ack.error.why} {ack.error.next}
              </InlineAlert>
            ) : null}
            <div>
              <Button
                variant="secondary"
                loading={ack.busy}
                onClick={async () => {
                  if (await ack.run()) {
                    toast.toast({ title: t("feedback.acknowledged_toast"), tone: "success" });
                    onDone();
                    void refresh();
                  }
                }}
              >
                {t("feedback.send_ack")}
              </Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function FeedbackPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const loc = useLocation();
  const r = useResource<FeedbackModel>("/feedback");
  const [tab, setTab] = useState(loc.hash === "results" ? "results" : "feedback");
  if (r.error)
    return <LoadError error={r.error} onRetry={r.reload} titleKey="feedback.error.title" />;
  if (!r.data) return <PageSkeleton />;
  const m = r.data;
  return (
    <div className="poe-page poe-read">
      <PageHeader title={t("feedback.title")} purpose={t("feedback.purpose")} />
      <Tabs
        value={tab}
        onChange={setTab}
        label={t("feedback.title")}
        tabs={[
          {
            id: "feedback",
            label: t("feedback.tab.feedback"),
            count: m.unread || undefined,
            content: m.feedback.length ? (
              <div className="poe-stack-v">
                {m.feedback.map((f) => (
                  <FeedbackCard key={f.id} f={f} onDone={r.reload} />
                ))}
              </div>
            ) : (
              <EmptyState
                illustration="measuring"
                title={t("feedback.empty.title")}
                description={t("feedback.empty.body")}
              />
            ),
          },
          {
            id: "returned",
            label: t("feedback.tab.returned"),
            count: m.returned.length || undefined,
            content: m.returned.length ? (
              <div className="poe-stack-v">
                {m.returned.map((e) => (
                  <Card key={e.id}>
                    <CardHeader title={e.title} level={3} />
                    <CardBody>
                      <p>
                        <strong>{t("feedback.returned.reason")}:</strong>{" "}
                        {e.returnReason ?? t("next.fix_evidence.body_none")}
                      </p>
                      <GoButton
                        href={`/evidence/new?fix=${e.id}`}
                        variant="primary"
                        leadingIcon="camera"
                      >
                        {t("evidence.fix")}
                      </GoButton>
                    </CardBody>
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState compact illustration="success" title={t("feedback.returned.empty")} />
            ),
          },
          {
            id: "results",
            label: t("feedback.tab.results"),
            content: (
              <div className="poe-stack-v" id="results">
                {m.provisional ? (
                  <InlineAlert tone="info">{t("feedback.results.provisional")}</InlineAlert>
                ) : null}
                {m.decisions.length ? (
                  m.decisions.map((d) => (
                    <Card key={d.id}>
                      <CardHeader
                        title={
                          d.criterion
                            ? `${d.criterion.code} ${d.criterion.text}`
                            : d.unit
                              ? `${d.unit.code} ${d.unit.title}`
                              : t("feedback.tab.results")
                        }
                        level={3}
                        action={
                          <StatusChip
                            type={
                              d.outcome === "competent" || d.outcome === "accepted"
                                ? "accepted"
                                : "returned"
                            }
                            label={t(`outcome.${d.outcome}` as Key)}
                            size="sm"
                          />
                        }
                      />
                      <CardBody>
                        {d.rationale ? <p>{d.rationale}</p> : null}
                        <p className="poe-muted">
                          {t("feedback.decided_by", {
                            name: d.by ?? "",
                            date: formatDate(d.decidedAt, locale, timeZone),
                          })}
                          {d.official ? ` · ${t("feedback.results.official")}` : ""}
                        </p>
                      </CardBody>
                    </Card>
                  ))
                ) : (
                  <EmptyState
                    compact
                    illustration="portfolio"
                    title={t("feedback.results.empty")}
                  />
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
