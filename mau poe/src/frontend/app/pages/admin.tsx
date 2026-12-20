import { useEffect, useState } from "react";
import {
  Avatar,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  Dialog,
  InlineAlert,
  PageHeader,
  Select,
  StatCard,
  StatusChip,
  TextField,
  useCopy,
  useToast,
  type Column,
  type MenuItem,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import { Pills, useAgo, useFmtDate } from "../staff-ui";
import { useSession } from "../session";
import type { AuditModel, HealthModel, UserRow, UsersModel, UserStatus } from "../staff-models";

const STATUS_CHIP: Record<UserStatus, "accepted" | "neutral" | "waiting" | "draft"> = {
  active: "accepted",
  suspended: "neutral",
  invited: "waiting",
  no_login: "draft",
};
const humanise = (a: string) => {
  const s = a.replace(/[._:]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const Err = ({ e }: { e: { title: string; why: string; next: string } | null }) =>
  e ? (
    <InlineAlert tone="danger" title={e.title} live>
      {e.why} {e.next}
    </InlineAlert>
  ) : null;

/* ------------------------------------------------------------------ invite */
function InviteDialog({
  open,
  onClose,
  data,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  data: UsersModel;
  onDone: () => void;
}) {
  const t = useT();
  const copy = useCopy();
  const [f, setF] = useState({
    name: "",
    email: "",
    username: "",
    role: "internal_assessor",
    programme: "",
  });
  const [made, setMade] = useState<{ username: string; temporaryPassword: string } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (open) {
      setF({
        name: "",
        email: "",
        username: "",
        role: "internal_assessor",
        programme: data.programmes[0]?.id ?? "",
      });
      setMade(null);
      setCopied(false);
    } /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [open]);
  const act = useAction(async () =>
    post<{ id: string; username: string; temporaryPassword: string }>("/admin/users", {
      name: f.name,
      email: f.email,
      username: f.username || undefined,
      role: f.role,
      programmes: f.programme ? [f.programme] : [],
    }),
  );
  const create = async () => {
    const r = await act.run();
    if (r) {
      setMade(r);
      onDone();
    }
  };
  const close = () => {
    onClose();
  };
  if (made)
    return (
      <Dialog
        open={open}
        onClose={close}
        title={t("invite.done_title", { name: f.name })}
        description={t("invite.done_body")}
        footer={
          <Button variant="primary" onClick={close}>
            {t("invite.close")}
          </Button>
        }
      >
        <div className="poe-stack-v">
          <div>
            <div className="poe-muted">{t("invite.username_label")}</div>
            <div className="poe-secret">{made.username}</div>
          </div>
          <div>
            <div className="poe-muted">{t("invite.password_label")}</div>
            <div className="poe-secret">{made.temporaryPassword}</div>
          </div>
          <div>
            <Button
              variant="secondary"
              leadingIcon="copy"
              onClick={async () => setCopied(await copy(made.temporaryPassword))}
            >
              {copied ? t("invite.copied") : t("invite.copy")}
            </Button>
          </div>
        </div>
      </Dialog>
    );
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("invite.title")}
      description={t("invite.purpose")}
      footer={
        <>
          <Button variant="tertiary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={create}
            loading={act.busy}
            disabled={f.name.trim().length < 2 || !f.email.includes("@")}
          >
            {t("invite.confirm")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <TextField
          label={t("invite.name")}
          value={f.name}
          onChange={(v) => setF({ ...f, name: v })}
          required
          autoFocus
        />
        <TextField
          label={t("invite.email")}
          type="email"
          value={f.email}
          onChange={(v) => setF({ ...f, email: v })}
          required
        />
        <TextField
          label={t("invite.username")}
          help={t("invite.username_help")}
          value={f.username}
          onChange={(v) => setF({ ...f, username: v })}
          optional
        />
        <Select
          label={t("invite.role")}
          value={f.role}
          onChange={(v) => setF({ ...f, role: v })}
          width="full"
          options={data.roleChoices.map((r) => ({
            value: r.value,
            label: t(`users.role.${r.value}` as Key),
          }))}
        />
        <Select
          label={t("invite.programme")}
          value={f.programme}
          onChange={(v) => setF({ ...f, programme: v })}
          width="full"
          options={[
            { value: "", label: t("users.all_programmes") },
            ...data.programmes.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        <Err e={act.error} />
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ detail panel */
function Detail({ u, data, onChanged }: { u: UserRow; data: UsersModel; onChanged: () => void }) {
  const t = useT();
  const { toast } = useToast();
  const [role, setRole] = useState(u.role ?? "student");
  const [prog, setProg] = useState(u.programmes[0]?.id ?? "");
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    setRole(u.role ?? "student");
    setProg(u.programmes[0]?.id ?? "");
  }, [u.id, u.role, u.programmes]);
  const save = useAction(async () =>
    post(`/admin/users/${u.id}`, {
      ...(role !== u.role ? { role } : {}),
      ...(prog !== (u.programmes[0]?.id ?? "") ? { programmes: prog ? [prog] : [] } : {}),
    }),
  );
  const sus = useAction(async (suspended: boolean) => post(`/admin/users/${u.id}`, { suspended }));
  const dirty = role !== (u.role ?? "student") || prog !== (u.programmes[0]?.id ?? "");
  const independence = role === "internal_assessor" || role === "internal_verifier";
  const doSave = async () => {
    const r = await save.run();
    if (r) {
      toast({ title: t("users.saved"), message: u.name, tone: "success" });
      onChanged();
    }
  };
  const doSuspend = async () => {
    const r = await sus.run(u.status !== "suspended");
    setAsk(false);
    if (r) {
      toast({
        title: t(u.status === "suspended" ? "users.reinstated" : "users.suspended", {
          name: u.name,
        }),
        tone: "success",
      });
      onChanged();
    }
  };
  return (
    <aside className="poe-detail" aria-label={u.name}>
      <div className="poe-detail__who">
        <Avatar name={u.name} size={48} />
        <div>
          <h2 className="poe-detail__name">{u.name}</h2>
          <p className="poe-detail__mail">{u.email ?? u.username ?? ""}</p>
        </div>
      </div>
      <Select
        label={t("users.detail.role")}
        value={role}
        onChange={setRole}
        width="full"
        disabled={u.isYou}
        help={t(`users.role.desc.${role}` as Key)}
        options={data.roleChoices.map((r) => ({
          value: r.value,
          label: t(`users.role.${r.value}` as Key),
        }))}
      />
      <Select
        label={t("users.detail.programme")}
        value={prog}
        onChange={setProg}
        width="full"
        options={[
          { value: "", label: t("users.all_programmes") },
          ...data.programmes.map((p) => ({ value: p.id, label: p.name })),
        ]}
      />
      {independence ? (
        <InlineAlert tone="warning" title={undefined}>
          {t("users.independence")}
        </InlineAlert>
      ) : null}
      <Err e={save.error ?? sus.error} />
      <div className="poe-detail__actions">
        <Button variant="primary" onClick={doSave} loading={save.busy} disabled={!dirty}>
          {t("users.detail.save")}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setRole(u.role ?? "student");
            setProg(u.programmes[0]?.id ?? "");
          }}
          disabled={!dirty}
        >
          {t("users.detail.cancel")}
        </Button>
      </div>
      {u.canSignIn && !u.isYou ? (
        <button
          type="button"
          className="poe-dangerlink"
          onClick={() => (u.status === "suspended" ? void doSuspend() : setAsk(true))}
        >
          {t(u.status === "suspended" ? "users.detail.reinstate" : "users.detail.suspend")}
        </button>
      ) : !u.canSignIn ? (
        <p className="poe-muted">{t("users.no_login_note")}</p>
      ) : null}
      <ConfirmDialog
        open={ask}
        onClose={() => setAsk(false)}
        onConfirm={doSuspend}
        destructive
        loading={sus.busy}
        title={t("users.suspend_title", { name: u.name })}
        consequence={t("users.suspend_body")}
        confirmLabel={t("users.suspend_confirm")}
      />
    </aside>
  );
}

/** Who can do what, and for which learners. */
export function UsersPage() {
  const t = useT();
  const { toast } = useToast();
  const [tab, setTab] = useState<"all" | "assessors" | "learners" | "invites">("all");
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const qs = new URLSearchParams({ tab });
  if (q.trim()) qs.set("q", q.trim());
  const r = useResource<UsersModel>(`/admin/users?${qs}`);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const sel = d.rows.find((x) => x.id === pick) ?? d.rows[0] ?? null;
  const c = d.counts;
  const cols: Column<UserRow>[] = [
    {
      id: "name",
      header: t("users.col.name"),
      primary: true,
      width: "14rem",
      sortValue: (x) => x.name,
      cell: (x) => (
        <span className="poe-person">
          <Avatar name={x.name} size={32} />
          <span className="poe-person__name">
            {x.name}
            {x.isYou ? ` (${t("users.you")})` : ""}
          </span>
        </span>
      ),
    },
    {
      id: "role",
      header: t("users.col.role"),
      sortValue: (x) => x.role ?? "",
      cell: (x) =>
        x.role && d.roleChoices.some((c) => c.value === x.role)
          ? t(`users.role.${x.role}` as Key)
          : x.persona
            ? t(`role.${x.persona}` as Key)
            : "—",
    },
    {
      id: "see",
      header: t("users.col.see"),
      cell: (x) =>
        x.programmes.length
          ? x.programmes.map((p) => p.name).join(", ")
          : t("users.all_programmes"),
    },
    {
      id: "status",
      header: t("users.col.status"),
      showOnPhone: true,
      cell: (x) => (
        <StatusChip type={STATUS_CHIP[x.status]} label={t(`users.status.${x.status}` as Key)} />
      ),
    },
  ];
  const actions = (x: UserRow): MenuItem[] => [
    { id: "open", label: t("users.detail.role"), icon: "pencil", onSelect: () => setPick(x.id) },
    ...(x.canSignIn && !x.isYou
      ? [
          {
            id: "sus",
            label: t(x.status === "suspended" ? "users.detail.reinstate" : "users.detail.suspend"),
            icon: "lock" as const,
            destructive: x.status !== "suspended",
            separated: true,
            onSelect: () => {
              void post(`/admin/users/${x.id}`, { suspended: x.status !== "suspended" }).then(
                () => {
                  toast({
                    title: t(x.status === "suspended" ? "users.reinstated" : "users.suspended", {
                      name: x.name,
                    }),
                    tone: "success",
                  });
                  r.reload();
                },
              );
            },
          },
        ]
      : []),
  ];
  return (
    <div className="poe-page">
      <PageHeader
        title={t("users.title")}
        display
        purpose={t("users.purpose")}
        primaryAction={
          <Button variant="primary" leadingIcon="plus" onClick={() => setInviting(true)}>
            {t("users.invite")}
          </Button>
        }
      />
      <div className="poe-toolbar">
        <Pills
          value={tab}
          onChange={setTab}
          label={t("users.title")}
          items={[
            { id: "all", label: t("users.tab.all"), count: c.all },
            { id: "assessors", label: t("users.tab.assessors"), count: c.assessors },
            { id: "learners", label: t("users.tab.learners"), count: c.learners },
            { id: "invites", label: t("users.tab.invites"), count: c.invites },
          ]}
        />
        <TextField
          label={t("users.search")}
          hideLabel
          placeholder={t("users.search")}
          type="search"
          value={q}
          onChange={setQ}
          width="md"
        />
      </div>
      <div className="poe-users">
        <DataTable
          caption={t("users.caption")}
          columns={cols}
          rows={d.rows}
          rowId={(x) => x.id}
          onRowOpen={(x) => setPick(x.id)}
          rowActions={actions}
          rowActionsLabel={(x) => t("users.row_actions", { name: x.name })}
          pageSize={25}
        />
        {sel ? (
          <Detail u={sel} data={d} onChanged={r.reload} />
        ) : (
          <aside className="poe-detail">
            <p className="poe-muted">{t("users.detail.pick")}</p>
          </aside>
        )}
      </div>
      <InviteDialog open={inviting} onClose={() => setInviting(false)} data={d} onDone={r.reload} />
    </div>
  );
}

/* ------------------------------------------------------------------ audit, health, home */
export function AuditPage() {
  const t = useT();
  const fmt = useFmtDate();
  const [q, setQ] = useState("");
  const r = useResource<AuditModel>(
    `/admin/audit?limit=100${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`,
  );
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  type Row = AuditModel["rows"][number];
  const time = (iso: string) =>
    `${fmt(iso)} ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" })}`;
  const cols: Column<Row>[] = [
    {
      id: "when",
      header: t("audit.col.when"),
      sortValue: (x) => x.seq,
      cell: (x) => <span className="poe-numcell">{time(x.at)}</span>,
    },
    { id: "who", header: t("audit.col.who"), cell: (x) => x.actor ?? "—" },
    { id: "action", header: t("audit.col.action"), primary: true, cell: (x) => humanise(x.action) },
    {
      id: "item",
      header: t("audit.col.item"),
      cell: (x) => [x.entity, x.entityId].filter(Boolean).join(" · ") || "—",
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader title={t("audit.title")} display purpose={t("audit.purpose")} />
      <TextField
        label={t("audit.search")}
        hideLabel
        placeholder={t("audit.search")}
        type="search"
        value={q}
        onChange={setQ}
        width="md"
      />
      <DataTable
        caption={t("audit.caption")}
        columns={cols}
        rows={r.data.rows}
        rowId={(x) => String(x.seq)}
        empty={{ title: t("audit.empty") }}
        sort={{ id: "when", dir: "desc" }}
        pageSize={25}
      />
      <p className="poe-muted">
        {t("audit.total", { shown: r.data.rows.length, total: r.data.total })}
      </p>
    </div>
  );
}

export function HealthPage() {
  const t = useT();
  const ago = useAgo();
  const r = useResource<HealthModel>("/admin/health");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const h = r.data;
  const tone = h.status === "healthy" ? "covered" : h.status === "unknown" ? "draft" : "returned";
  return (
    <div className="poe-page">
      <PageHeader
        title={t("health.title")}
        display
        purpose={t("health.purpose")}
        secondaryActions={<StatusChip type={tone} label={t(`health.status.${h.status}` as Key)} />}
        primaryAction={
          <Button variant="secondary" leadingIcon="refresh" onClick={r.reload}>
            {t("common.retry")}
          </Button>
        }
      />
      {h.checkedAt ? (
        <p className="poe-muted">{t("health.checked", { when: ago(h.checkedAt) })}</p>
      ) : null}
      <div className="poe-kpis">
        <StatCard
          label={t("health.pending")}
          value={h.queue.pending}
          icon="mail"
          tone={h.queue.pending ? "warning" : "neutral"}
        />
        <StatCard
          label={t("health.failed")}
          value={h.queue.failed}
          icon="alert"
          tone={h.queue.failed ? "danger" : "neutral"}
        />
        <StatCard label={t("health.sent")} value={h.queue.sent} icon="send" tone="success" />
        <StatCard label={t("health.reviews")} value={h.totals.openReviews} icon="clipboard-check" />
      </div>
      <div className="poe-overview">
        <Card>
          <CardHeader title={t("health.probes")} />
          <CardBody>
            {h.probes.length ? (
              h.probes.map((p) => (
                <div className="poe-critrow" key={p.name}>
                  <StatusChip
                    type={p.ok ? "covered" : "returned"}
                    label={p.ok ? t("health.status.healthy") : t("health.status.unhealthy")}
                    size="sm"
                  />
                  <span className="poe-critrow__text">
                    <span>{humanise(p.name)}</span>
                    {p.detail ? <span className="poe-critrow__sub">{p.detail}</span> : null}
                  </span>
                  <span />
                </div>
              ))
            ) : (
              <p className="poe-muted">{t("health.probes_empty")}</p>
            )}
          </CardBody>
        </Card>
        <div className="poe-overview__col">
          <Card>
            <CardHeader title={t("health.backup")} />
            <CardBody>
              <p>{h.lastBackup?.at ? ago(h.lastBackup.at) : t("health.no_backup")}</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("health.totals")} />
            <CardBody className="poe-stack-v">
              <p>
                {t("health.users")}: <strong>{h.totals.users}</strong>
              </p>
              <p>
                {t("health.portfolios")}: <strong>{h.totals.portfolios}</strong>
              </p>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function AdminHomePage() {
  const t = useT();
  const { session } = useSession();
  const ago = useAgo();
  const h = useResource<HealthModel>("/admin/health");
  const u = useResource<UsersModel>("/admin/users");
  const a = useResource<AuditModel>("/admin/audit?limit=10");
  if ((h.error && !h.data) || (u.error && !u.data))
    return (
      <LoadError
        error={(h.error ?? u.error)!}
        onRetry={() => {
          h.reload();
          u.reload();
        }}
      />
    );
  if (!h.data || !u.data) return <PageSkeleton />;
  const tone =
    h.data.status === "healthy" ? "covered" : h.data.status === "unknown" ? "draft" : "returned";
  return (
    <div className="poe-page">
      <PageHeader
        title={t("admin.title", { name: session!.user.name.split(" ")[0] })}
        display
        purpose={t("admin.purpose")}
        primaryAction={
          <RouteLink href="/users" className="poe-textlink">
            {t("admin.manage_users")}
          </RouteLink>
        }
      />
      <div className="poe-kpis">
        <StatCard
          label={t("admin.users_card")}
          value={u.data.counts.all}
          icon="users"
          href="/users"
        />
        <StatCard
          label={t("health.reviews")}
          value={h.data.totals.openReviews}
          icon="clipboard-check"
        />
        <StatCard
          label={t("health.pending")}
          value={h.data.queue.pending}
          icon="mail"
          tone={h.data.queue.failed ? "danger" : "neutral"}
        />
        <div className="poe-kpi">
          <span className="poe-kpi__label">{t("health.title")}</span>
          <StatusChip type={tone} label={t(`health.status.${h.data.status}` as Key)} />
        </div>
      </div>
      <Card>
        <CardHeader
          title={t("admin.recent")}
          action={
            <RouteLink href="/audit" className="poe-textlink">
              {t("admin.recent_all")}
            </RouteLink>
          }
        />
        <CardBody>
          {(a.data?.rows ?? []).slice(0, 8).map((x) => (
            <div className="poe-critrow" key={x.seq}>
              <span className="poe-critrow__sub">{ago(x.at)}</span>
              <span className="poe-critrow__text">
                <span>{humanise(x.action)}</span>
                <span className="poe-critrow__sub">{x.actor ?? ""}</span>
              </span>
              <span />
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
