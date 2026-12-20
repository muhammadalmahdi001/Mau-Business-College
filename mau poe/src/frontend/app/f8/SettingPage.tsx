import { useState } from "react";
import "./f8.css";
import { Button, Dialog, InlineAlert, PageHeader, StatusChip, TextArea } from "../design";
import { useAction, useResource } from "../data";
import { post } from "../api";
import { useT } from "../i18n/i18n";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import type { SettingDetail } from "./models";
import { STATUS_TONE } from "./logic";

/** All versions of one setting, with the actions that apply to the whole setting: a new version, restoring an older one, retiring it. */
export function SettingPage({ id }: { id: string }) {
  const t = useT();
  const go = useNavigate();
  const r = useResource<SettingDetail>(`/settings/${encodeURIComponent(id)}`, [id]);
  const [dlg, setDlg] = useState<{ kind: "restore"; version: number } | { kind: "retire" } | null>(
    null,
  );
  const draft = useAction(async () => {
    const d = await post<{ versionId: string }>(`/settings/${encodeURIComponent(id)}/draft`, {});
    go(`/settings/version/${encodeURIComponent(d.versionId)}`);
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
  const { setting, versions, capabilities: caps } = r.data;
  const hasOpen = versions.some((v) => ["draft", "submitted", "approved"].includes(v.status));
  return (
    <div className="poe-page f8-page">
      <PageHeader
        title={setting.name}
        purpose={`${r.data.label} · ${r.data.scopeLabel}: ${setting.scope === "*" ? t("s8.scope_all") : setting.scope}`}
        breadcrumb={[{ label: t("s8.title"), href: "/settings" }, { label: setting.name }]}
      />
      {setting.archived ? <InlineAlert tone="warning">{t("s8.retired")}</InlineAlert> : null}
      {draft.error ? (
        <InlineAlert tone="danger" live title={draft.error.title}>
          {draft.error.why} {draft.error.next}
        </InlineAlert>
      ) : null}
      <div className="f8-actions">
        {caps.edit && !setting.archived ? (
          <Button
            variant="primary"
            disabled={hasOpen}
            disabledReason={hasOpen ? t("s8.one_open") : undefined}
            loading={draft.busy}
            onClick={() => void draft.run()}
          >
            {t("s8.new_version")}
          </Button>
        ) : null}
        {caps.approve && !setting.archived ? (
          <Button variant="destructive-outline" onClick={() => setDlg({ kind: "retire" })}>
            {t("s8.retire")}
          </Button>
        ) : null}
      </div>
      <table className="f8-table">
        <thead>
          <tr>
            <th scope="col">{t("s8.col_version")}</th>
            <th scope="col">{t("s8.col_state")}</th>
            <th scope="col">{t("s8.col_what")}</th>
            <th scope="col">{t("s8.col_who")}</th>
            <th scope="col">
              <span className="poe-sr-only">{t("s8.col_actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.id}>
              <th scope="row">
                <RouteLink
                  href={`/settings/version/${encodeURIComponent(v.id)}`}
                  className="poe-textlink"
                >
                  v{v.version}
                </RouteLink>
              </th>
              <td>
                <StatusChip
                  type={STATUS_TONE[v.status]}
                  label={t(`s8.status.${v.status}` as never, { n: v.version })}
                />
                {v.effectiveFrom ? (
                  <div className="muted">{new Date(v.effectiveFrom).toLocaleDateString()}</div>
                ) : null}
              </td>
              <td>
                {v.summary}
                {v.changeNote ? <div className="muted">{v.changeNote}</div> : null}
                {v.decisionNote ? <div className="muted">“{v.decisionNote}”</div> : null}
              </td>
              <td>
                {v.author}
                {v.decidedBy ? (
                  <div className="muted">{t("s8.decided_by", { who: v.decidedBy })}</div>
                ) : null}
              </td>
              <td>
                {caps.edit && v.status === "superseded" && !hasOpen && !setting.archived ? (
                  <Button
                    variant="tertiary"
                    size="S"
                    onClick={() => setDlg({ kind: "restore", version: v.version })}
                  >
                    {t("s8.restore")}
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {dlg ? (
        <ReasonDialog
          dlg={dlg}
          id={id}
          onClose={() => setDlg(null)}
          onDone={(go2) => {
            setDlg(null);
            if (go2) go(go2);
            else r.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ReasonDialog({
  dlg,
  id,
  onClose,
  onDone,
}: {
  dlg: { kind: "restore"; version: number } | { kind: "retire" };
  id: string;
  onClose: () => void;
  onDone: (goTo?: string) => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  const act = useAction(async () => {
    if (dlg.kind === "restore") {
      const v = await post<{ versionId: string }>(`/settings/${encodeURIComponent(id)}/rollback`, {
        version: dlg.version,
        note,
      });
      onDone(`/settings/version/${encodeURIComponent(v.versionId)}`);
    } else {
      await post(`/settings/${encodeURIComponent(id)}/retire`, { note });
      onDone();
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={
        dlg.kind === "restore" ? t("s8.restore_title", { n: dlg.version }) : t("s8.retire_title")
      }
      description={dlg.kind === "restore" ? t("s8.restore_help") : t("s8.retire_help")}
      tone={dlg.kind === "retire" ? "destructive" : "default"}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant={dlg.kind === "retire" ? "destructive" : "primary"}
            disabled={note.trim().length < 5}
            loading={act.busy}
            onClick={() => void act.run()}
          >
            {dlg.kind === "restore" ? t("s8.restore_go") : t("s8.retire_go")}
          </Button>
        </>
      }
    >
      <TextArea
        label={t("s8.reason")}
        rows={3}
        maxLength={300}
        required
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
