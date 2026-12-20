import { Fragment } from "react";
import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Icon,
  InlineAlert,
  PageHeader,
  ProgressBar,
  formatDateTime,
  useDesign,
  useCopy,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useSession } from "../session";
import { GoButton, LoadError, PageSkeleton } from "../ui";
import type { ChecklistModel, Receipt } from "../models";

export function SubmitPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const { refresh } = useSession();
  const copy = useCopy();
  const r = useResource<ChecklistModel>("/submit/checklist");
  const past = useResource<{ receipts: Receipt[] }>("/submit/receipts");
  const [own, setOwn] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<Receipt | null>(null);
  const sign = useAction(async () => {
    await post("/declaration", { ownWork: true });
    return true;
  });
  const send = useAction(async () => (await post<{ receipt: Receipt }>("/submit")).receipt);
  if (r.error)
    return <LoadError error={r.error} onRetry={r.reload} titleKey="submit.error.title" />;
  if (!r.data) return <PageSkeleton />;
  const c = r.data;
  const has = (k: string) => c.blockers.find((b) => b.kind === k);
  if (done)
    return (
      <div className="poe-page poe-read">
        <EmptyState
          illustration="success"
          title={t("submit.done_title")}
          description={t("submit.done_body")}
          action={
            <GoButton href="/" variant="primary">
              {t("submit.done_home")}
            </GoButton>
          }
        />
        <Card>
          <CardHeader title={t("submit.receipt")} level={2} />
          <CardBody>
            <p>
              {t("submit.receipt_version", { number: done.versionNo })} ·{" "}
              {t("submit.receipt_items", { count: done.itemCount })}
            </p>
            <p className="poe-muted">
              {t("submit.receipt_time", { date: formatDateTime(done.takenAt, locale, timeZone) })}
            </p>
            <p className="poe-muted">
              {t("submit.receipt_proof")}:{" "}
              <code className="poe-code">{done.contentSha256.slice(0, 16)}…</code>{" "}
              <Button
                size="S"
                variant="tertiary"
                onClick={() => void copy(done.contentSha256)}
                leadingIcon="copy"
              >
                {t("common.save")}
              </Button>
            </p>
          </CardBody>
        </Card>
      </div>
    );
  const item = (ok: boolean, okText: string, badText: string, action?: any) => (
    <li className={`poe-check ${ok ? "is-ok" : "is-bad"}`}>
      <Icon name={ok ? "check-circle" : "warning"} size={22} />
      <span>{ok ? okText : badText}</span>
      {!ok ? action : null}
    </li>
  );
  const missing = has("missing_evidence");
  const ret = has("returned_evidence");
  const st = has("state");
  const signed = !has("declaration");
  return (
    <div className="poe-page poe-read">
      <PageHeader title={t("submit.title")} purpose={t("submit.purpose")} />
      <Card>
        <CardHeader title={t("submit.checklist")} level={2} />
        <CardBody>
          <ul className="poe-checklist" role="list">
            {item(
              !missing,
              t("submit.ok.evidence"),
              t("submit.block.missing_evidence", { count: missing?.params.count }),
              <GoButton
                href={`/evidence/new${missing?.params.criteria?.[0] ? `?criterion=${missing.params.criteria[0].id}` : ""}`}
                size="S"
                variant="secondary"
              >
                {t("submit.add_for")}
              </GoButton>,
            )}
            {item(
              !ret,
              t("submit.ok.returned"),
              t("submit.block.returned_evidence", { count: ret?.params.count }),
              <GoButton href="/feedback" size="S" variant="secondary">
                {t("submit.fix_it")}
              </GoButton>,
            )}
            {item(!st, t("submit.ok.state"), t("submit.block.state", { state: st?.params.state }))}
            {c.blockers
              .filter((b) => b.kind === "template_section")
              .map((b) => (
                <Fragment key={String(b.params.sectionId)}>
                  {item(
                    false,
                    "",
                    t("submit.block.template_section", {
                      title: String(b.params.title ?? ""),
                      why: String(b.params.why ?? ""),
                    }),
                    <GoButton href="/evidence/new" size="S" variant="secondary">
                      {t("submit.fix_it")}
                    </GoButton>,
                  )}
                </Fragment>
              ))}
            {item(
              signed,
              c.declarationSignedAt
                ? t("submit.declaration.signed", {
                    date: formatDateTime(c.declarationSignedAt, locale, timeZone),
                  })
                : t("submit.ok.declaration"),
              t("submit.block.declaration"),
            )}
          </ul>
          {missing?.params.criteria?.length ? (
            <details className="poe-details">
              <summary>
                {t("submit.block.missing_evidence", { count: missing.params.count })}
              </summary>
              <ul role="list">
                {missing.params.criteria.map((k: any) => (
                  <li key={k.id}>
                    <strong>{k.code}</strong> {k.text}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </CardBody>
      </Card>
      {!signed ? (
        <Card>
          <CardHeader title={t("submit.declaration.title")} level={2} />
          <CardBody className="poe-stack-v">
            <p className="poe-quote">{t("submit.declaration.text")}</p>
            <Checkbox label={t("submit.declaration.check")} checked={own} onChange={setOwn} />
            {sign.error ? (
              <InlineAlert tone="danger" live title={sign.error.title}>
                {sign.error.why} {sign.error.next}
              </InlineAlert>
            ) : null}
            <div>
              <Button
                variant="secondary"
                disabled={!own}
                loading={sign.busy}
                onClick={async () => {
                  if (await sign.run()) r.reload();
                }}
              >
                {t("submit.declaration.sign")}
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardBody className="poe-stack-v">
          <ProgressBar
            value={
              c.units.length
                ? Math.round(
                    (c.units.reduce((n, u) => n + u.covered, 0) /
                      Math.max(
                        1,
                        c.units.reduce((n, u) => n + u.total, 0),
                      )) *
                      100,
                  )
                : 0
            }
            label={t("submit.evidence_count", { count: c.evidenceCount })}
          />
          {send.error ? (
            <InlineAlert tone="danger" live title={send.error.title}>
              {send.error.why} {send.error.next}
              {send.error.reference ? ` (${send.error.reference})` : ""}
            </InlineAlert>
          ) : null}
          <div>
            <Button
              variant="primary"
              size="L"
              disabled={!c.ready}
              disabledReason={!c.ready ? t("submit.send_disabled") : undefined}
              onClick={() => setConfirm(true)}
              leadingIcon="send"
            >
              {t("submit.send")}
            </Button>
          </div>
        </CardBody>
      </Card>
      {past.data?.receipts.length ? (
        <Card>
          <CardHeader title={t("submit.receipts")} level={2} />
          <CardBody>
            <ul role="list" className="poe-stack-v">
              {past.data.receipts.map((x) => (
                <li key={x.id}>
                  {t("submit.receipt_version", { number: x.versionNo })} ·{" "}
                  {formatDateTime(x.takenAt, locale, timeZone)} ·{" "}
                  {t("submit.receipt_items", { count: x.itemCount })}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        loading={send.busy}
        title={t("submit.confirm_title")}
        consequence={t("submit.confirm_body")}
        confirmLabel={t("submit.confirm_action")}
        onConfirm={async () => {
          const rc = await send.run();
          setConfirm(false);
          if (rc) {
            setDone(rc);
            void refresh();
          } else r.reload();
        }}
      />
    </div>
  );
}
void ({} as Key);
