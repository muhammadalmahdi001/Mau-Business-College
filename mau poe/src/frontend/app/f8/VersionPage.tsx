import { useEffect, useMemo, useState } from "react";
import "./f8.css";
import {
  Banner,
  Button,
  Dialog,
  InlineAlert,
  PageHeader,
  StatusChip,
  Tabs,
  TextArea,
  TextField,
  Timeline,
} from "../design";
import { useAction, useResource } from "../data";
import { post } from "../api";
import { useT } from "../i18n/i18n";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import { FORMS } from "./forms";
import type { Validation, VersionDetail } from "./models";
import {
  defaultEffective,
  effectiveToIso,
  groupChanges,
  localProblems,
  nextSteps,
  showValue,
  STATUS_TONE,
} from "./logic";

/** One version of a setting: edit it while it is a draft, check it, send it for a second person, and decide on it if you are that person. */
export function VersionPage({ id }: { id: string }) {
  const t = useT();
  const path = `/settings/versions/${encodeURIComponent(id)}`;
  const r = useResource<VersionDetail>(path, [id]);
  const [content, setContent] = useState<Record<string, any> | null>(null);
  const [note, setNote] = useState("");
  const [validation, setValidation] = useState<Validation | null>(null);
  const [dialog, setDialog] = useState<"approve" | "reject" | "withdraw" | null>(null);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    if (r.data) {
      setContent(r.data.version.content);
      setNote(r.data.version.changeNote);
      setValidation(r.data.version.validation ?? null);
      setSaved(true);
    }
  }, [r.data]);
  const save = useAction(async () => {
    const d = await post<VersionDetail>(path, { rev: r.data!.rev, content, changeNote: note });
    setSaved(true);
    r.reload();
    return d;
  });
  const check = useAction(async () => {
    if (!saved) await post(path, { rev: r.data!.rev, content, changeNote: note });
    const c = await post<{ validation: Validation }>(`${path}/check`);
    setValidation(c.validation);
    setSaved(true);
    return c;
  });
  const submit = useAction(async () => {
    if (!saved) await post(path, { rev: r.data!.rev, content, changeNote: note });
    await post(`${path}/submit`, { note });
    r.reload();
  });
  if (r.error)
    return (
      <div className="poe-page f8-page">
        <LoadError error={r.error} onRetry={r.reload} />
      </div>
    );
  if (!r.data || !content)
    return (
      <div className="poe-page f8-page">
        <PageSkeleton />
      </div>
    );
  const v = r.data.version;
  const caps = r.data.capabilities;
  const steps = nextSteps(v.status, caps);
  const Form = FORMS[v.kind];
  const readOnly = !caps.canEdit;
  const probs = localProblems(v.kind, content);
  const edit = (next: Record<string, any>) => {
    setContent(next);
    setSaved(false);
    setValidation(null);
  };
  return (
    <div className="poe-page f8-page">
      <PageHeader
        title={t("s8.version_title", { name: v.title, n: v.version })}
        purpose={r.data.summary}
        breadcrumb={[{ label: t("s8.title"), href: "/settings" }, { label: v.title }]}
      />
      <div className="f8-statusbar">
        <StatusChip
          type={STATUS_TONE[v.status]}
          label={t(`s8.status.${v.status}` as never, { n: v.version })}
        />
        {!saved ? (
          <span className="f8-unsaved" role="status">
            {t("s8.unsaved")}
          </span>
        ) : null}
        <RouteLink href={`/settings/${encodeURIComponent(v.settingId)}`} className="poe-textlink">
          {t("s8.all_versions")}
        </RouteLink>
      </div>
      {v.status === "rejected" && v.decisionNote ? (
        <InlineAlert tone="warning" title={t("s8.rejected_title")}>
          {v.decisionNote}
        </InlineAlert>
      ) : null}
      {caps.selfApprovalBlocked ? <Banner tone="info">{t("s8.self_blocked")}</Banner> : null}
      {v.status === "approved" && v.effectiveFrom ? (
        <Banner tone="info">
          {t("s8.goes_live", { when: new Date(v.effectiveFrom).toLocaleString() })}
        </Banner>
      ) : null}
      <Tabs
        label={t("s8.tabs")}
        tabs={[
          {
            id: "edit",
            label: t("s8.tab_settings"),
            content: (
              <div>
                {readOnly ? <p className="muted">{t("s8.read_only")}</p> : null}
                <Form content={content} onChange={edit} disabled={readOnly} />
                {!readOnly ? (
                  <TextArea
                    label={t("s8.change_note")}
                    help={t("s8.change_note_help")}
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(x: string) => {
                      setNote(x);
                      setSaved(false);
                    }}
                  />
                ) : null}
              </div>
            ),
          },
          {
            id: "changes",
            label: t("s8.tab_changes"),
            count: r.data.changes.length,
            content: <Changes d={r.data} />,
          },
          {
            id: "history",
            label: t("s8.tab_history"),
            content: (
              <Timeline
                items={v.events
                  .slice()
                  .reverse()
                  .map((e) => ({
                    id: `${e.at}-${e.event}`,
                    time: e.at,
                    title: t(`s8.event.${e.event}` as never),
                    body: `${e.by}${e.note ? ` — ${e.note}` : ""}`,
                  }))}
                label={t("s8.tab_history")}
              />
            ),
          },
        ]}
      />
      {validation ? (
        <div className="f8-validation">
          {validation.valid ? (
            <InlineAlert tone="success" live title={t("s8.check_ok")}>
              {t("s8.check_ok_why", { rule: validation.service })}
            </InlineAlert>
          ) : (
            <InlineAlert tone="danger" live title={t("s8.check_bad")}>
              <ul>
                {validation.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </InlineAlert>
          )}
        </div>
      ) : null}
      {probs.length && !readOnly ? (
        <p className="f8-hint f8-hint--warn" role="status">
          {t("s8.local_problems")}
        </p>
      ) : null}
      {[save, check, submit].map((a) =>
        a.error ? (
          <InlineAlert
            key={a.error.reference + a.error.title}
            tone="danger"
            live
            title={a.error.title}
          >
            {a.error.why} {a.error.next}
          </InlineAlert>
        ) : null,
      )}
      <div className="f8-actions">
        {steps.includes("save") ? (
          <Button
            variant="secondary"
            loading={save.busy}
            disabled={saved}
            onClick={() => void save.run()}
          >
            {t("s8.save")}
          </Button>
        ) : null}
        {steps.includes("check") ? (
          <Button variant="secondary" loading={check.busy} onClick={() => void check.run()}>
            {t("s8.check")}
          </Button>
        ) : null}
        {steps.includes("submit") ? (
          <Button variant="primary" loading={submit.busy} onClick={() => void submit.run()}>
            {t("s8.submit")}
          </Button>
        ) : null}
        {steps.includes("approve") ? (
          <Button variant="primary" onClick={() => setDialog("approve")}>
            {t("s8.approve")}
          </Button>
        ) : null}
        {steps.includes("reject") ? (
          <Button variant="secondary" onClick={() => setDialog("reject")}>
            {t("s8.reject")}
          </Button>
        ) : null}
        {steps.includes("withdraw") ? (
          <Button variant="tertiary" onClick={() => setDialog("withdraw")}>
            {t("s8.withdraw")}
          </Button>
        ) : null}
      </div>
      {dialog ? (
        <DecisionDialog
          kind={dialog}
          path={path}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            r.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function Changes({ d }: { d: VersionDetail }) {
  const t = useT();
  const g = useMemo(() => groupChanges(d.changes), [d.changes]);
  if (!d.changes.length)
    return <p className="muted">{d.comparedTo ? t("s8.no_changes") : t("s8.first_version")}</p>;
  return (
    <div className="f8-changes">
      <p className="muted">{t("s8.compared_to", { to: d.comparedTo ?? "" })}</p>
      <table className="f8-table">
        <thead>
          <tr>
            <th scope="col">{t("s8.col_field")}</th>
            <th scope="col">{t("s8.col_before")}</th>
            <th scope="col">{t("s8.col_after")}</th>
          </tr>
        </thead>
        <tbody>
          {[...g.changed, ...g.added, ...g.removed].map((c) => (
            <tr key={c.path} className={`f8-change f8-change--${c.type}`}>
              <th scope="row">{c.path}</th>
              <td>{showValue(c.before)}</td>
              <td>{showValue(c.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DecisionDialog({
  kind,
  path,
  onClose,
  onDone,
}: {
  kind: "approve" | "reject" | "withdraw";
  path: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  const [when, setWhen] = useState("");
  const [whenError, setWhenError] = useState("");
  const act = useAction(async () => {
    if (kind === "approve") {
      const iso = effectiveToIso(when);
      if (iso === null) {
        setWhenError(t("s8.bad_date"));
        return;
      }
      await post(`${path}/approve`, { note, effectiveFrom: iso });
    } else await post(`${path}/${kind}`, { note });
    onDone();
  });
  const needsNote = kind === "reject" && note.trim().length < 5;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(`s8.dlg.${kind}` as never)}
      description={t(`s8.dlg.${kind}_help` as never)}
      tone={kind === "reject" ? "destructive" : "default"}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant={kind === "reject" ? "destructive" : "primary"}
            disabled={needsNote}
            loading={act.busy}
            onClick={() => void act.run()}
          >
            {t(`s8.dlg.${kind}_go` as never)}
          </Button>
        </>
      }
    >
      {kind === "approve" ? (
        <TextField
          label={t("s8.effective")}
          help={whenError || t("s8.effective_help")}
          error={whenError || undefined}
          type="text"
          placeholder={defaultEffective(new Date(), 1)}
          value={when}
          onChange={(x) => {
            setWhen(x);
            setWhenError("");
          }}
          optional
        />
      ) : null}
      <TextArea
        label={t(kind === "reject" ? "s8.reason" : "s8.note")}
        rows={3}
        maxLength={500}
        value={note}
        required={kind === "reject"}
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
