import { useMemo, useState } from "react";
import "./f8.css";
import {
  Button,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  Select,
  StatusChip,
  TextField,
} from "../design";
import { useAction, useResource } from "../data";
import { post, get } from "../api";
import { useT } from "../i18n/i18n";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import {
  KIND_ORDER,
  type KindInfo,
  type Overview,
  type SettingKind,
  type SettingRow,
} from "./models";
import { STATUS_TONE, whenLive } from "./logic";

/** The settings centre: every rule the college owns, who last changed it, and what is waiting for a second person. */
export function SettingsPage() {
  const t = useT();
  const go = useNavigate();
  const r = useResource<Overview>("/settings/overview");
  const [creating, setCreating] = useState<KindInfo | null>(null);
  const grouped = useMemo(
    () =>
      KIND_ORDER.map((k) => ({
        info: r.data?.kinds.find((x) => x.kind === k),
        rows: (r.data?.settings ?? []).filter((s) => s.kind === k),
      })).filter((g) => g.info),
    [r.data],
  );
  const waiting = useMemo(
    () => (r.data?.settings ?? []).filter((s) => s.open?.status === "submitted"),
    [r.data],
  );
  return (
    <div className="poe-page f8-page">
      <PageHeader
        title={t("s8.title")}
        purpose={t("s8.purpose")}
        secondaryActions={
          r.data?.kinds.some((k) => k.edit) ? <ImportExport onDone={r.reload} /> : null
        }
      />
      {r.error ? <LoadError error={r.error} onRetry={r.reload} /> : null}
      {!r.error && !r.data ? <PageSkeleton /> : null}
      {r.data && !r.data.canSeeAny ? (
        <InlineAlert tone="info">{t("s8.no_access")}</InlineAlert>
      ) : null}
      {waiting.length ? (
        <InlineAlert tone="warning" title={t("s8.waiting_title", { count: waiting.length })}>
          {waiting.map((s) => (
            <RouteLink
              key={s.id}
              href={`/settings/version/${encodeURIComponent(s.open!.id)}`}
              className="poe-textlink f8-chiplink"
            >
              {s.name} · v{s.open!.version}
            </RouteLink>
          ))}
        </InlineAlert>
      ) : null}
      {grouped.map(({ info, rows }) => (
        <section key={info!.kind} className="f8-kind" aria-labelledby={`k-${info!.kind}`}>
          <header className="f8-kind__head">
            <div>
              <h2 id={`k-${info!.kind}`}>{info!.label}</h2>
              <p className="muted">{info!.description}</p>
            </div>
            {info!.edit ? (
              <Button variant="secondary" size="S" onClick={() => setCreating(info!)}>
                {t("s8.new")}
              </Button>
            ) : null}
          </header>
          {!rows.length ? (
            <p className="muted f8-empty">{t("s8.none_yet")}</p>
          ) : (
            <ul className="f8-rows" role="list">
              {rows.map((s) => (
                <SettingRowView key={s.id} s={s} scopeLabel={info!.scopeLabel} />
              ))}
            </ul>
          )}
        </section>
      ))}
      {creating ? (
        <CreateDialog
          info={creating}
          onClose={() => setCreating(null)}
          onCreated={(vid) => {
            setCreating(null);
            go(`/settings/version/${encodeURIComponent(vid)}`);
          }}
        />
      ) : null}
    </div>
  );
}

function SettingRowView({ s, scopeLabel }: { s: SettingRow; scopeLabel: string }) {
  const t = useT();
  const live = s.active;
  const open = s.open;
  const when = whenLive(open?.effectiveFrom, new Date());
  return (
    <li className="f8-row">
      <div className="f8-row__main">
        <RouteLink
          href={`/settings/${encodeURIComponent(s.id)}`}
          className="poe-textlink f8-row__name"
        >
          {s.name}
        </RouteLink>
        <span className="muted f8-row__scope">
          {scopeLabel}: {s.scope === "*" ? t("s8.scope_all") : s.scope}
        </span>
        {live ? (
          <span className="f8-row__summary">{live.summary}</span>
        ) : (
          <span className="muted f8-row__summary">{t("s8.not_live")}</span>
        )}
      </div>
      <div className="f8-row__state">
        {live ? (
          <StatusChip type="accepted" label={t("s8.live_v", { n: live.version })} />
        ) : (
          <StatusChip type="neutral" label={t("s8.status.none")} />
        )}
        {open ? (
          <RouteLink
            href={`/settings/version/${encodeURIComponent(open.id)}`}
            className="f8-chiplink"
          >
            <StatusChip
              type={STATUS_TONE[open.status]}
              label={t(`s8.status.${open.status}` as never, { n: open.version })}
            />
            {open.status === "approved" && when.state === "later" ? (
              <span className="muted"> {t("s8.in_days", { count: when.days })}</span>
            ) : null}
          </RouteLink>
        ) : null}
      </div>
    </li>
  );
}

function CreateDialog({
  info,
  onClose,
  onCreated,
}: {
  info: KindInfo;
  onClose: () => void;
  onCreated: (versionId: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState(info.label);
  const [scope, setScope] = useState("*");
  const [programme, setProgramme] = useState("");
  const act = useAction(
    async () =>
      (
        await post<{ versionId: string }>("/settings", {
          kind: info.kind,
          name,
          scope: scope === "*" ? "*" : programme.trim(),
        })
      ).versionId,
  );
  const ok = name.trim().length >= 3 && (scope === "*" || programme.trim().length > 0);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("s8.create_title", { kind: info.label })}
      description={t("s8.create_help")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!ok}
            loading={act.busy}
            onClick={async () => {
              const id = await act.run();
              if (id) onCreated(id);
            }}
          >
            {t("s8.create")}
          </Button>
        </>
      }
    >
      <TextField label={t("s8.name")} value={name} maxLength={120} onChange={setName} required />
      <Select
        label={info.scopeLabel}
        value={scope}
        width="md"
        options={[
          { value: "*", label: t("s8.scope_all") },
          { value: "one", label: t("s8.scope_single", { what: info.scopeLabel.toLowerCase() }) },
        ]}
        onChange={setScope}
      />
      {scope !== "*" ? (
        <TextField
          label={t("s8.scope_value", { what: info.scopeLabel })}
          value={programme}
          onChange={setProgramme}
          help={t("s8.scope_value_help")}
          required
        />
      ) : null}
      {act.error ? (
        <InlineAlert tone="danger" live title={act.error.title}>
          {act.error.why} {act.error.next}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}

/** Download what is live, or load a bundle from another install as drafts (never live without approval). */
function ImportExport({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const exp = useAction(async () => {
    const b = await get<unknown>("/settings/export");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(b, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `poe-settings-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  const imp = useAction(async (file: File) => {
    const text = await file.text();
    let bundle: unknown;
    try {
      bundle = JSON.parse(text);
    } catch {
      setMsg({ tone: "danger", text: t("s8.import_bad") });
      return;
    }
    const r = await post<{ created: string[]; skipped: unknown[] }>("/settings/import", bundle);
    setMsg({
      tone: "success",
      text: t("s8.import_done", { created: r.created.length, skipped: r.skipped.length }),
    });
    onDone();
  });
  return (
    <div className="f8-io">
      <Button variant="tertiary" size="S" loading={exp.busy} onClick={() => void exp.run()}>
        {t("s8.export")}
      </Button>
      <label className="f8-file">
        <span className="poe-btn poe-btn--tertiary poe-btn--s">{t("s8.import")}</span>
        <input
          type="file"
          accept="application/json"
          className="poe-sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void imp.run(f);
            e.target.value = "";
          }}
        />
      </label>
      {msg ? (
        <span role="status" className={msg.tone === "danger" ? "f8-msg f8-msg--bad" : "f8-msg"}>
          {msg.text}
        </span>
      ) : null}
      {imp.error ? (
        <span role="alert" className="f8-msg f8-msg--bad">
          {imp.error.why}
        </span>
      ) : null}
    </div>
  );
}
export type { SettingKind };
void EmptyState;
