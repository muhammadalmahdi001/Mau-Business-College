import { useState } from "react";
import "./f8.css";
import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  StatusChip,
  Tabs,
  TextField,
  useToast,
} from "../design";
import { useAction, useResource } from "../data";
import { get, post } from "../api";
import { useT } from "../i18n/i18n";
import { LoadError, PageSkeleton } from "../ui";
import type { DeliveryRow, HookRow, KeyRow, PlatformOverview } from "./models";

/** For administrators: machine keys for the main portal, event subscriptions (webhooks), and how the service is doing. */
export function PlatformPage() {
  const t = useT();
  const r = useResource<PlatformOverview>("/platform/overview");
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
      <PageHeader title={t("s8.p.title")} purpose={t("s8.p.purpose")} />
      <Tabs
        label={t("s8.p.tabs")}
        tabs={[
          { id: "status", label: t("s8.p.tab_status"), content: <Status d={d} /> },
          {
            id: "keys",
            label: t("s8.p.tab_keys"),
            count: d.keys.filter((k) => k.status === "active").length,
            content: <Keys d={d} reload={r.reload} />,
          },
          {
            id: "hooks",
            label: t("s8.p.tab_hooks"),
            count: d.webhooks.length,
            content: <Hooks d={d} reload={r.reload} />,
          },
        ]}
      />
    </div>
  );
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

function Status({ d }: { d: PlatformOverview }) {
  const t = useT();
  const q = d.queue;
  const bad = (q.dead ?? 0) > 0 || (d.loop?.failures ?? 0) > 0 || !!d.loop?.lastError;
  return (
    <div className="f8-status">
      {bad ? (
        <InlineAlert tone="warning" title={t("s8.p.attention")}>
          {(q.dead ?? 0) > 0 ? t("s8.p.dead_jobs", { count: q.dead }) : null}{" "}
          {d.loop?.lastError ? t("s8.p.loop_error", { error: d.loop.lastError }) : null}
        </InlineAlert>
      ) : (
        <InlineAlert tone="success">{t("s8.p.all_good")}</InlineAlert>
      )}
      <dl className="f8-kv">
        <div>
          <dt>{t("s8.p.uptime")}</dt>
          <dd>{fmtUptime(d.uptimeSec)}</dd>
        </div>
        <div>
          <dt>{t("s8.p.env")}</dt>
          <dd>
            {d.env} · Node {d.node}
          </dd>
        </div>
        <div>
          <dt>{t("s8.p.queued")}</dt>
          <dd>{q.queued ?? 0}</dd>
        </div>
        <div>
          <dt>{t("s8.p.running")}</dt>
          <dd>{q.running ?? 0}</dd>
        </div>
        <div>
          <dt>{t("s8.p.failed")}</dt>
          <dd>{(q.failed ?? 0) + (q.dead ?? 0)}</dd>
        </div>
        <div>
          <dt>{t("s8.p.events")}</dt>
          <dd>{d.events.last}</dd>
        </div>
        {d.loop ? (
          <>
            <div>
              <dt>{t("s8.p.passes")}</dt>
              <dd>{d.loop.passes}</dd>
            </div>
            <div>
              <dt>{t("s8.p.last_pass")}</dt>
              <dd>{d.loop.lastDurationMs} ms</dd>
            </div>
          </>
        ) : null}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ machine keys */
function Keys({ d, reload }: { d: PlatformOverview; reload: () => void }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<{ title: string; secret: string } | null>(null);
  const toast = useToast();
  const revoke = useAction(async (id: string) => {
    await post(`/platform/keys/${id}/revoke`);
    reload();
  });
  const rotate = useAction(async (k: KeyRow) => {
    const r = await post<{ key: string }>(`/platform/keys/${k.id}/rotate`, { graceHours: 24 });
    setShown({ title: t("s8.p.key_rotated", { name: k.name }), secret: r.key });
    reload();
  });
  return (
    <div>
      <div className="f8-actions">
        <Button variant="primary" onClick={() => setAdding(true)}>
          {t("s8.p.key_new")}
        </Button>
      </div>
      {!d.keys.length ? (
        <EmptyState
          illustration="tools"
          title={t("s8.p.keys_empty")}
          description={t("s8.p.keys_empty_why")}
        />
      ) : (
        <table className="f8-table">
          <thead>
            <tr>
              <th scope="col">{t("s8.p.col_name")}</th>
              <th scope="col">{t("s8.p.col_roles")}</th>
              <th scope="col">{t("s8.p.col_used")}</th>
              <th scope="col">{t("s8.p.col_state")}</th>
              <th scope="col">
                <span className="poe-sr-only">{t("s8.col_actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {d.keys.map((k) => (
              <tr key={k.id}>
                <th scope="row">
                  {k.name}
                  <div className="muted">
                    {k.id} · {k.prefix}…
                    {k.ipAllowlist?.length ? ` · ${k.ipAllowlist.join(", ")}` : ""}
                  </div>
                </th>
                <td>{k.roles.join(", ")}</td>
                <td>
                  {k.lastUsedAt ? (
                    <>
                      {new Date(k.lastUsedAt).toLocaleString()}
                      <div className="muted">{k.lastUsedIp}</div>
                    </>
                  ) : (
                    <span className="muted">{t("s8.p.never")}</span>
                  )}
                </td>
                <td>
                  <StatusChip
                    type={
                      k.status === "active"
                        ? "accepted"
                        : k.status === "revoked"
                          ? "returned"
                          : "neutral"
                    }
                    label={t(`s8.p.key_${k.status}` as never)}
                  />
                  {k.expiresAt ? (
                    <div className="muted">{new Date(k.expiresAt).toLocaleDateString()}</div>
                  ) : null}
                </td>
                <td>
                  {k.status === "active" ? (
                    <>
                      <Button
                        variant="tertiary"
                        size="S"
                        loading={rotate.busy}
                        onClick={() => void rotate.run(k)}
                      >
                        {t("s8.p.rotate")}
                      </Button>
                      <Button
                        variant="destructive-outline"
                        size="S"
                        loading={revoke.busy}
                        onClick={() => void revoke.run(k.id)}
                      >
                        {t("s8.p.revoke")}
                      </Button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {revoke.error || rotate.error ? (
        <InlineAlert tone="danger" live title={(revoke.error ?? rotate.error)!.title}>
          {(revoke.error ?? rotate.error)!.why}
        </InlineAlert>
      ) : null}
      {adding ? (
        <NewKey
          roles={d.roles}
          onClose={() => setAdding(false)}
          onCreated={(name, secret) => {
            setAdding(false);
            setShown({ title: t("s8.p.key_created", { name }), secret });
            reload();
          }}
        />
      ) : null}
      {shown ? (
        <Dialog
          open
          onClose={() => setShown(null)}
          title={shown.title}
          description={t("s8.p.secret_once")}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(shown.secret);
                  toast.toast({ tone: "success", title: t("s8.p.copied") } as never);
                }}
              >
                {t("s8.p.copy")}
              </Button>
              <Button variant="primary" onClick={() => setShown(null)}>
                {t("s8.p.done")}
              </Button>
            </>
          }
        >
          <code className="f8-secret" tabIndex={0}>
            {shown.secret}
          </code>
        </Dialog>
      ) : null}
    </div>
  );
}

function NewKey({
  roles,
  onClose,
  onCreated,
}: {
  roles: string[];
  onClose: () => void;
  onCreated: (name: string, secret: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [days, setDays] = useState("365");
  const [ips, setIps] = useState("");
  const act = useAction(async () => {
    const r = await post<{ key: string }>("/platform/keys", {
      name,
      roles: picked,
      expiresInDays: days ? Number(days) : undefined,
      ipAllowlist: ips.split(/[,\s]+/).filter(Boolean),
    });
    onCreated(name, r.key);
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("s8.p.key_new")}
      description={t("s8.p.key_help")}
      size="lg"
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={name.trim().length < 3 || !picked.length}
            loading={act.busy}
            onClick={() => void act.run()}
          >
            {t("s8.create")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("s8.p.col_name")}
        value={name}
        onChange={setName}
        required
        maxLength={60}
        help={t("s8.p.key_name_help")}
      />
      <fieldset className="f8-fieldset">
        <legend>{t("s8.p.col_roles")}</legend>
        <div className="f8-checks">
          {roles.map((r) => (
            <Checkbox
              key={r}
              label={r.replace(/_/g, " ")}
              checked={picked.includes(r)}
              onChange={(on) => setPicked(on ? [...picked, r] : picked.filter((x) => x !== r))}
            />
          ))}
        </div>
      </fieldset>
      <TextField
        label={t("s8.p.expires")}
        type="number"
        width="sm"
        suffix={t("s8.p.days")}
        value={days}
        onChange={setDays}
        help={t("s8.p.expires_help")}
      />
      <TextField
        label={t("s8.p.ips")}
        value={ips}
        onChange={setIps}
        optional
        help={t("s8.p.ips_help")}
      />
      {act.error ? (
        <InlineAlert tone="danger" live title={act.error.title}>
          {act.error.why} {act.error.next}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ webhooks */
function Hooks({ d, reload }: { d: PlatformOverview; reload: () => void }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ title: string; secret: string } | null>(null);
  const [looking, setLooking] = useState<HookRow | null>(null);
  const ping = useAction(async (h: HookRow) => {
    await post(`/platform/webhooks/${h.id}/ping`);
    reload();
  });
  const toggle = useAction(async (h: HookRow) => {
    await post(`/platform/webhooks/${h.id}`, { active: !h.active });
    reload();
  });
  const rotate = useAction(async (h: HookRow) => {
    const r = await post<{ secret: string }>(`/platform/webhooks/${h.id}/rotate`, {
      graceHours: 24,
    });
    setSecret({ title: t("s8.p.hook_rotated"), secret: r.secret });
    reload();
  });
  const del = useAction(async (h: HookRow) => {
    await post(`/platform/webhooks/${h.id}/delete`);
    reload();
  });
  return (
    <div>
      <div className="f8-actions">
        <Button variant="primary" onClick={() => setAdding(true)}>
          {t("s8.p.hook_new")}
        </Button>
      </div>
      {!d.webhooks.length ? (
        <EmptyState
          illustration="tools"
          title={t("s8.p.hooks_empty")}
          description={t("s8.p.hooks_empty_why")}
        />
      ) : (
        <ul className="f8-rows" role="list">
          {d.webhooks.map((h) => (
            <li key={h.id} className="f8-row f8-row--hook">
              <div className="f8-row__main">
                <strong>{h.description || h.url}</strong>
                <span className="muted f8-url">{h.url}</span>
                <span className="muted">{h.events.join(", ")}</span>
                {h.disabledReason ? (
                  <InlineAlert tone="warning">{h.disabledReason}</InlineAlert>
                ) : null}
              </div>
              <div className="f8-row__state">
                <StatusChip
                  type={h.active ? "accepted" : "returned"}
                  label={t(h.active ? "s8.p.hook_on" : "s8.p.hook_off")}
                />
                <span className="muted">
                  {t("s8.p.counts", {
                    ok: h.deliveries.delivered,
                    bad: h.deliveries.failed,
                    wait: h.deliveries.pending,
                  })}
                </span>
                <div className="f8-actions">
                  <Button
                    variant="tertiary"
                    size="S"
                    loading={ping.busy}
                    onClick={() => void ping.run(h)}
                  >
                    {t("s8.p.ping")}
                  </Button>
                  <Button variant="tertiary" size="S" onClick={() => setLooking(h)}>
                    {t("s8.p.deliveries")}
                  </Button>
                  <Button
                    variant="tertiary"
                    size="S"
                    loading={toggle.busy}
                    onClick={() => void toggle.run(h)}
                  >
                    {t(h.active ? "s8.p.pause" : "s8.p.resume")}
                  </Button>
                  <Button variant="tertiary" size="S" onClick={() => void rotate.run(h)}>
                    {t("s8.p.rotate")}
                  </Button>
                  <Button variant="destructive-outline" size="S" onClick={() => void del.run(h)}>
                    {t("s8.remove")}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <NewHook
          onClose={() => setAdding(false)}
          onCreated={(s) => {
            setAdding(false);
            setSecret({ title: t("s8.p.hook_created"), secret: s });
            reload();
          }}
        />
      ) : null}
      {secret ? (
        <Dialog
          open
          onClose={() => setSecret(null)}
          title={secret.title}
          description={t("s8.p.secret_once")}
          footer={
            <Button variant="primary" onClick={() => setSecret(null)}>
              {t("s8.p.done")}
            </Button>
          }
        >
          <code className="f8-secret" tabIndex={0}>
            {secret.secret}
          </code>
        </Dialog>
      ) : null}
      {looking ? <Deliveries hook={looking} onClose={() => setLooking(null)} /> : null}
    </div>
  );
}

function NewHook({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  const t = useT();
  const cat = useResource<{ events: Array<{ type: string; description: string }> }>(
    "/platform/events/catalogue",
  );
  const [url, setUrl] = useState("https://");
  const [desc, setDesc] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [priv, setPriv] = useState(false);
  const act = useAction(async () => {
    const r = await post<{ secret: string }>("/platform/webhooks", {
      url,
      description: desc,
      events,
      allowPrivateNetwork: priv,
    });
    onCreated(r.secret);
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("s8.p.hook_new")}
      description={t("s8.p.hook_help")}
      size="lg"
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("s8.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={url.length < 10 || !events.length}
            loading={act.busy}
            onClick={() => void act.run()}
          >
            {t("s8.create")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("s8.p.url")}
        type="url"
        value={url}
        onChange={setUrl}
        required
        help={t("s8.p.url_help")}
      />
      <TextField label={t("s8.p.desc")} value={desc} onChange={setDesc} optional maxLength={200} />
      <fieldset className="f8-fieldset">
        <legend>{t("s8.p.which_events")}</legend>
        {(cat.data?.events ?? []).map((e) => (
          <Checkbox
            key={e.type}
            label={
              <>
                <code>{e.type}</code> — {e.description}
              </>
            }
            checked={events.includes(e.type)}
            onChange={(on) =>
              setEvents(on ? [...events, e.type] : events.filter((x) => x !== e.type))
            }
          />
        ))}
      </fieldset>
      <Checkbox
        label={t("s8.p.private")}
        help={t("s8.p.private_help")}
        checked={priv}
        onChange={setPriv}
      />
      {act.error ? (
        <InlineAlert tone="danger" live title={act.error.title}>
          {act.error.why} {act.error.next}
        </InlineAlert>
      ) : null}
    </Dialog>
  );
}

function Deliveries({ hook, onClose }: { hook: HookRow; onClose: () => void }) {
  const t = useT();
  const r = useResource<{ deliveries: DeliveryRow[] }>(`/platform/webhooks/${hook.id}/deliveries`);
  const replay = useAction(async (id: string) => {
    await post(`/platform/deliveries/${id}/replay`);
    r.reload();
  });
  void get;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("s8.p.deliveries_of", { name: hook.description || hook.id })}
      size="lg"
      footer={
        <Button variant="primary" onClick={onClose}>
          {t("s8.p.done")}
        </Button>
      }
    >
      {!r.data ? (
        <PageSkeleton />
      ) : !r.data.deliveries.length ? (
        <p className="muted">{t("s8.p.no_deliveries")}</p>
      ) : (
        <table className="f8-table">
          <thead>
            <tr>
              <th scope="col">{t("s8.p.col_event")}</th>
              <th scope="col">{t("s8.p.col_state")}</th>
              <th scope="col">{t("s8.p.col_tries")}</th>
              <th scope="col">
                <span className="poe-sr-only">{t("s8.col_actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {r.data.deliveries.map((x) => (
              <tr key={x.id}>
                <th scope="row">
                  {x.eventType}
                  <div className="muted">{new Date(x.createdAt).toLocaleString()}</div>
                </th>
                <td>
                  <StatusChip
                    type={
                      x.status === "delivered"
                        ? "accepted"
                        : x.status === "pending"
                          ? "waiting"
                          : "returned"
                    }
                    label={t(`s8.p.dl.${x.status}` as never)}
                  />
                </td>
                <td>
                  {x.attempts.map((a) => (a.ok ? "✓" : a.status || "✗")).join(" ")}
                  {x.attempts.at(-1)?.error ? (
                    <div className="muted">{x.attempts.at(-1)!.error}</div>
                  ) : null}
                </td>
                <td>
                  <Button
                    variant="tertiary"
                    size="S"
                    loading={replay.busy}
                    onClick={() => void replay.run(x.id)}
                  >
                    {t("s8.p.replay")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Dialog>
  );
}
