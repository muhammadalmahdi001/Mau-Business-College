// A58 IAM — the admin access desk: session limits and who is near them, administrator two-step enforcement, the password policy, temporary accounts,
// archived accounts, duplicate-account review, delegated administration, and support-assisted account recovery.
// Real routes (under /registry-iam): GET|POST /sessions/limit, GET /sessions/usage, POST /sessions/admin-end/:id, GET|POST /mfa/enforcement, GET /mfa/missing, POST /mfa/remind,
// GET|POST /password-policy, POST /password-policy/reset, GET|POST /temp-accounts, POST /temp-accounts/:id/extend|/permanent, GET /archive, POST /archive/:id|/archive/:id/restore,
// GET /duplicates, POST /duplicates/check|/duplicates/dismiss|/duplicates/confirm, GET|POST /delegations, POST /delegations/:id/revoke|/delegations/act,
// GET|POST /recovery, POST /recovery/:id/approve|/recovery/:id/reject, GET|POST /email/required, GET /email/unverified.
// The server decides who may act. Replaces generated forms for IAM013, IAM021, IAM031, IAM032, IAM036, IAM037, IAM041, IAM042 and SEC052.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  TabPanel,
  Tabs,
  useAction,
  useGet,
  when,
} from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Field,
  Figure,
  FigureRow,
  SearchBox,
  SubHead,
  TwoStep,
  plural,
  useCall,
  useFilter,
} from "../../components/portal/ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  NumberField,
  PageHeader,
  Segmented,
  StackedBar,
  ToneBadge,
  asArr,
  bool,
  first,
  inDays,
  label,
  num,
  rec,
  str,
  toLocalInput,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import {
  ChipGroup,
  Dot,
  Explain,
  PersonPicker,
  Secret,
  Timeline,
  nameOf,
  useDirectory,
  type Person,
} from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-iam";
const TABS = [
  { id: "sessions", label: "Sessions and sign-in" },
  { id: "mfa", label: "Two-step for administrators" },
  { id: "policy", label: "Password policy" },
  { id: "temp", label: "Temporary accounts" },
  { id: "archive", label: "Archived accounts" },
  { id: "dups", label: "Duplicate accounts" },
  { id: "delegate", label: "Delegated administration" },
  { id: "recovery", label: "Account recovery" },
];

type Dir = { people: Person[]; ok: boolean | null };

/* ---------- sessions ---------- */
function SessionsTab({ dir }: { dir: Dir }) {
  const limit = useGet<Rec>(`${B}/sessions/limit`);
  const usage = useGet<Rec>(`${B}/sessions/usage`);
  const email = useGet<Rec>(`${B}/email/unverified`);
  const save = useAction(() => {
    limit.reload();
    usage.reload();
  });
  const end = useAction(() => usage.reload());
  const req = useAction(() => email.reload());
  const [max, setMax] = useState("");
  const [target, setTarget] = useState("");
  const cur = num(rec(limit.data).maxSessions, 5);
  const u = rec(usage.data);
  const top = asArr<Rec>(u, "top");
  const atLimit = num(u.atLimit);
  const e = rec(email.data);
  const unverified = num(first(e.unverified, e.count, e.total), 0);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Devices allowed per person" value={cur} />
        <Figure label="People at the limit" value={atLimit} tone={atLimit ? "warn" : "ok"} />
        <Figure
          label="Highest use now"
          value={top.length ? num(top[0].sessions) : 0}
          hint="Open sessions for one person"
        />
        <Figure label="Unverified e-mails" value={unverified} tone={unverified ? "warn" : "ok"} />
      </FigureRow>
      <Cols>
        <Card title="How many devices may one person be signed in on">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await save.run(
                  `${B}/sessions/limit`,
                  "POST",
                  { maxSessions: Number(max) },
                  "Limit saved.",
                )
              )
                setMax("");
            }}
          >
            <NumberField
              label="New limit"
              value={max}
              onChange={setMax}
              min={1}
              max={50}
              hint={`Now ${cur}. When someone goes over, their oldest session is closed.`}
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={save.busy || !max || Number(max) < 1}
            >
              Save limit
            </button>
            <Notice msg={save.msg} err={save.err} />
          </form>
        </Card>
        <Card title="Require a verified e-mail">
          <p className="text-sm">
            When on, accounts must confirm their e-mail address before using some tools.{" "}
            {unverified > 0
              ? `${plural(unverified, "account")} still ${unverified === 1 ? "has" : "have"} not verified.`
              : ""}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              className="btn-primary disabled:opacity-50"
              disabled={req.busy}
              onClick={() =>
                req.run(
                  `${B}/email/required`,
                  "POST",
                  { on: true },
                  "Verified e-mail is now required.",
                )
              }
            >
              Require it
            </button>
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={req.busy}
              onClick={() =>
                req.run(`${B}/email/required`, "POST", { on: false }, "No longer required.")
              }
            >
              Do not require it
            </button>
          </div>
          <div className="mt-2">
            <Notice msg={req.msg} err={req.err} />
          </div>
        </Card>
      </Cols>
      <SubHead title="Who has the most open sessions" hint="The top twenty people right now." />
      <Loaded q={usage}>
        {() =>
          top.length === 0 ? (
            <Empty>No one is signed in.</Empty>
          ) : (
            <>
              <BarList
                items={top
                  .slice(0, 10)
                  .map((t) => ({
                    label: nameOf(dir.people, str(t.userId)),
                    value: num(t.sessions),
                  }))}
                total={Math.max(cur, ...top.map((t) => num(t.sessions)))}
              />
              <DataTable
                caption="People with the most open sessions"
                rows={top}
                rowKey={(r) => str(r.userId)}
                pageSize={10}
                initialSort={{ key: "sessions", dir: -1 }}
                columns={[
                  {
                    key: "who",
                    head: "Person",
                    cell: (r) => nameOf(dir.people, str(r.userId)),
                    sort: (r) => nameOf(dir.people, str(r.userId)),
                  },
                  {
                    key: "sessions",
                    head: "Open sessions",
                    align: "right",
                    cell: (r) => (
                      <span className={num(r.sessions) >= cur ? "font-medium text-red-700" : ""}>
                        {num(r.sessions)}
                      </span>
                    ),
                    sort: (r) => num(r.sessions),
                  },
                  {
                    key: "act",
                    head: "",
                    cell: (r) => (
                      <TwoStep
                        danger
                        label="Sign them out"
                        sure="Yes, sign out everywhere"
                        disabled={end.busy}
                        onYes={() =>
                          end.run(
                            `${B}/sessions/admin-end/${encodeURIComponent(str(r.userId))}`,
                            "POST",
                            undefined,
                            "Signed out everywhere.",
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
            </>
          )
        }
      </Loaded>
      <Card title="Sign one person out everywhere">
        <div className="space-y-3">
          <PersonPicker
            labelText="Person"
            value={target}
            onChange={setTarget}
            people={dir.people}
            ok={dir.ok}
          />
          <TwoStep
            danger
            label="Sign this person out of every device"
            sure="Yes, sign them out"
            disabled={!target || end.busy}
            onYes={() =>
              end.run(
                `${B}/sessions/admin-end/${encodeURIComponent(target)}`,
                "POST",
                undefined,
                "Signed out everywhere.",
              )
            }
          />
          <Hint>
            They are told an administrator did this, and are advised to change their password.
          </Hint>
          <Notice msg={end.msg} err={end.err} />
        </div>
      </Card>
    </div>
  );
}

/* ---------- two-step for administrators ---------- */
function MfaTab({ dir }: { dir: Dir }) {
  const enf = useGet<Rec>(`${B}/mfa/enforcement`);
  const missing = useGet<Rec>(`${B}/mfa/missing`);
  const save = useAction(() => enf.reload());
  const remind = useAction();
  const e = rec(enf.data);
  const m = rec(missing.data);
  const list = asArr<Rec>(m, "missing");
  const total = num(m.privilegedAccounts);
  const withMfa = num(m.withMfa);
  const [grace, setGrace] = useState("");
  const f = useFilter(list, (r) => `${str(r.email)} ${str(r.role)}`);
  const left =
    e.graceDaysLeft === null || e.graceDaysLeft === undefined ? null : num(e.graceDaysLeft);
  return (
    <div className="space-y-4">
      <Loaded q={enf}>
        {() => (
          <Banner
            tone={bool(e.enforced) ? "ok" : "warn"}
            title={
              bool(e.enforced)
                ? "Two-step sign-in is required for administrators"
                : "Two-step sign-in is not required yet"
            }
          >
            {bool(e.enforced)
              ? left === null
                ? "Enforcement is on."
                : left > 0
                  ? `${plural(left, "day")} left of the grace period (${num(e.graceDays)} days in all).`
                  : "The grace period has ended: administrators without it are blocked at sign-in."
              : "Turn it on to protect accounts that can change records, money and access."}
          </Banner>
        )}
      </Loaded>
      <FigureRow>
        <Figure label="Privileged accounts" value={total} />
        <Figure label="With two-step" value={withMfa} tone="ok" />
        <Figure label="Without it" value={list.length} tone={list.length ? "danger" : "ok"} />
        <Figure label="Coverage" value={total ? `${Math.round((withMfa / total) * 100)}%` : "—"} />
      </FigureRow>
      {total > 0 && (
        <StackedBar
          label="Privileged accounts with two-step"
          parts={[
            { label: "Protected", value: withMfa, tone: "ok" },
            { label: "Not protected", value: list.length, tone: "danger" },
          ]}
        />
      )}
      <Cols>
        <Card title="Enforcement">
          <form className="space-y-3" onSubmit={(ev) => ev.preventDefault()}>
            <NumberField
              label="Grace period"
              value={grace}
              onChange={setGrace}
              min={0}
              max={90}
              suffix="days"
              hint={`Now ${num(e.graceDays)} days. Administrators have this long to set it up before they are blocked.`}
            />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="btn-primary disabled:opacity-50"
                disabled={save.busy || grace === ""}
                onClick={() =>
                  save.run(
                    `${B}/mfa/enforcement`,
                    "POST",
                    { enforced: true, graceDays: Number(grace) },
                    "Enforcement is on.",
                  )
                }
              >
                Require it
              </button>
              <TwoStep
                danger
                label="Stop requiring it"
                sure="Yes, stop requiring"
                disabled={save.busy}
                onYes={() =>
                  save.run(
                    `${B}/mfa/enforcement`,
                    "POST",
                    { enforced: false, graceDays: num(e.graceDays, 14) },
                    "Enforcement is off.",
                  )
                }
              />
            </div>
            <Notice msg={save.msg} err={save.err} />
          </form>
        </Card>
        <Card title="Remind the people without it">
          <p className="text-sm">
            Sends each of the {list.length} accounts below a notice telling them to turn on two-step
            sign-in.
          </p>
          <button
            className="btn-primary mt-3 disabled:opacity-50"
            disabled={remind.busy || list.length === 0}
            onClick={() => remind.run(`${B}/mfa/remind`, "POST", undefined, "Reminders sent.")}
          >
            Send reminders
          </button>
          <div className="mt-2">
            <Notice msg={remind.msg} err={remind.err} />
          </div>
        </Card>
      </Cols>
      <SubHead
        title="Administrators without two-step sign-in"
        action={<SearchBox label="Find an account" value={f.query} onChange={f.setQuery} />}
      />
      <Loaded q={missing}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>
              {list.length === 0 ? "Everyone with a privileged role has it on." : "No one matches."}
            </Empty>
          ) : (
            <DataTable
              caption="Administrators without two-step sign-in"
              rows={f.shown}
              rowKey={(r) => str(r.id)}
              columns={[
                {
                  key: "email",
                  head: "Account",
                  cell: (r) => str(r.email),
                  sort: (r) => str(r.email),
                },
                {
                  key: "role",
                  head: "Role",
                  cell: (r) => label(str(r.role)),
                  sort: (r) => str(r.role),
                },
                {
                  key: "who",
                  head: "Name in directory",
                  cell: (r) => nameOf(dir.people, str(r.id)),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- password policy ---------- */
function PolicyTab() {
  const q = useGet<Rec>(`${B}/password-policy`);
  const save = useAction(() => q.reload());
  const d = rec(q.data);
  const [form, setForm] = useState<Record<string, string>>({});
  const val = (k: string) => (form[k] !== undefined ? form[k] : str(d[k]));
  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = Object.keys(form).length > 0;
  const body = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(form)
          .filter(([, v]) => v !== "")
          .map(([k, v]) => [k, Number(v)]),
      ),
    [form],
  );
  const days = num(val("maxAgeDays"));
  return (
    <Loaded q={q}>
      {() => (
        <Cols>
          <Card title="Password rules for everyone">
            <form
              className="space-y-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (await save.run(`${B}/password-policy`, "POST", body, "Policy saved."))
                  setForm({});
              }}
            >
              <NumberField
                label="Shortest password"
                value={val("minLength")}
                onChange={set("minLength")}
                min={8}
                max={64}
                suffix="characters"
              />
              <NumberField
                label="Kinds of character"
                value={val("minClasses")}
                onChange={set("minClasses")}
                min={1}
                max={4}
                hint="Lower case, upper case, digits and symbols count as four kinds."
              />
              <NumberField
                label="Make people change it every"
                value={val("maxAgeDays")}
                onChange={set("maxAgeDays")}
                min={0}
                max={730}
                suffix="days"
                hint="0 means never. Long fixed limits are better than short ones: frequent changes push people to weak passwords."
              />
              <NumberField
                label="Do not allow the last"
                value={val("blockReuse")}
                onChange={set("blockReuse")}
                min={0}
                max={24}
                suffix="passwords again"
              />
              <div className="flex flex-wrap items-center gap-3">
                <button className="btn-primary disabled:opacity-50" disabled={save.busy || !dirty}>
                  Save policy
                </button>
                {dirty && (
                  <button type="button" className="text-sm underline" onClick={() => setForm({})}>
                    Undo my edits
                  </button>
                )}
              </div>
              <Notice msg={save.msg} err={save.err} />
            </form>
          </Card>
          <div className="space-y-4">
            <Card title="In plain words">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                <li>At least {num(val("minLength"), 10)} characters.</li>
                <li>Use at least {num(val("minClasses"), 3)} of: a–z, A–Z, 0–9, symbols.</li>
                <li>{days ? `Change it every ${days} days.` : "No forced change date."}</li>
                <li>Cannot repeat your last {plural(num(val("blockReuse"), 1), "password")}.</li>
              </ul>
              <Hint>People are held to the new rules the next time they set a password.</Hint>
            </Card>
            <Card title="Back to the college default" tone="warn">
              <p className="text-sm">
                Ten characters, three kinds, no forced change, no reuse of the last password.
              </p>
              <div className="mt-2">
                <TwoStep
                  danger
                  label="Reset to the default"
                  sure="Yes, reset"
                  disabled={save.busy}
                  onYes={async () => {
                    if (
                      await save.run(
                        `${B}/password-policy/reset`,
                        "POST",
                        undefined,
                        "Policy reset.",
                      )
                    )
                      setForm({});
                  }}
                />
              </div>
            </Card>
          </div>
        </Cols>
      )}
    </Loaded>
  );
}

/* ---------- temporary accounts ---------- */
function TempTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/temp-accounts`);
  const act = useAction(() => q.reload());
  const [user, setUser] = useState("");
  const [until, setUntil] = useState(toLocalInput(new Date(Date.now() + 30 * 86400000)));
  const [reason, setReason] = useState("");
  const [extend, setExtend] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(q.data, "accounts", "items");
  const f = useFilter(rows, (r) => `${str(r.email)} ${str(r.role)} ${str(r.reason)}`);
  const soon = rows.filter((r) => num(r.daysLeft) <= 7 && num(r.daysLeft) >= 0).length;
  const over = rows.filter((r) => num(r.daysLeft) < 0).length;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Temporary accounts" value={rows.length} />
        <Figure label="Ending within a week" value={soon} tone={soon ? "warn" : "ok"} />
        <Figure label="Already ended" value={over} tone={over ? "danger" : "ok"} />
        <Figure label="Still active" value={rows.filter((r) => bool(r.active)).length} />
      </FigureRow>
      <Card title="Make an account temporary">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/temp-accounts`,
                "POST",
                { userId: user, expiresAt: new Date(until).toISOString(), reason },
                "The account will close on that date.",
              )
            ) {
              setUser("");
              setReason("");
            }
          }}
        >
          <PersonPicker
            labelText="Account"
            value={user}
            onChange={setUser}
            people={dir.people}
            ok={dir.ok}
          />
          <Field
            label="Closes on"
            type="datetime-local"
            value={until}
            onChange={setUntil}
            required
          />
          <Field
            label="Reason"
            area
            rows={2}
            value={reason}
            onChange={setReason}
            max={300}
            required
            hint="For example: external examiner for the March sitting."
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !user || !until || reason.trim().length < 3}
          >
            Make it temporary
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SubHead
        title="Temporary accounts"
        action={<SearchBox label="Find" value={f.query} onChange={f.setQuery} />}
      />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No temporary accounts.</Empty>
          ) : (
            <ul className="space-y-2">
              {f.shown.map((r) => {
                const id = str(r.userId);
                const left = num(r.daysLeft, inDays(str(r.expiresAt)) ?? 0);
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium">{first(r.email, nameOf(dir.people, id))}</p>
                        <p className="text-xs text-ink/60">
                          {label(str(r.role))} · {str(r.reason)}
                        </p>
                      </div>
                      <Dot
                        tone={left < 0 ? "danger" : left <= 7 ? "warn" : "ok"}
                        text={
                          left < 0
                            ? `Ended ${-left} days ago`
                            : left === 0
                              ? "Ends today"
                              : `${plural(left, "day")} left`
                        }
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink/60">Closes {when(str(r.expiresAt))}</p>
                    <Fold title="Extend or make permanent">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Field
                            label="New closing date"
                            type="datetime-local"
                            value={
                              extend[id] ??
                              toLocalInput(
                                new Date(
                                  Date.parse(str(r.expiresAt)) + 30 * 86400000 || Date.now(),
                                ),
                              )
                            }
                            onChange={(v) => setExtend((x) => ({ ...x, [id]: v }))}
                          />
                          <button
                            className="btn-secondary disabled:opacity-50"
                            disabled={act.busy}
                            onClick={() =>
                              act.run(
                                `${B}/temp-accounts/${encodeURIComponent(id)}/extend`,
                                "POST",
                                {
                                  expiresAt: new Date(
                                    extend[id] ??
                                      toLocalInput(
                                        new Date(Date.parse(str(r.expiresAt)) + 30 * 86400000),
                                      ),
                                  ).toISOString(),
                                },
                                "Extended.",
                              )
                            }
                          >
                            Extend
                          </button>
                        </div>
                        <div className="space-y-2">
                          <p>Take away the closing date so this becomes a normal account.</p>
                          <TwoStep
                            label="Make permanent"
                            sure="Yes, make it permanent"
                            disabled={act.busy}
                            onYes={() =>
                              act.run(
                                `${B}/temp-accounts/${encodeURIComponent(id)}/permanent`,
                                "POST",
                                undefined,
                                "Now a permanent account.",
                              )
                            }
                          />
                        </div>
                      </div>
                    </Fold>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- archive ---------- */
function ArchiveTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/archive`);
  const act = useAction(() => q.reload());
  const [user, setUser] = useState("");
  const [reason, setReason] = useState("");
  const rows = asArr<Rec>(q.data, "accounts", "items");
  const f = useFilter(rows, (r) => `${str(r.email)} ${str(r.role)} ${str(r.reason)}`);
  return (
    <div className="space-y-4">
      <Explain title="What archiving does">
        An archived account cannot sign in and drops out of lists, but its records are kept. It can
        be restored later. Use it for people who have left; it is gentler than deleting.
      </Explain>
      <Card title="Archive an account">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/archive/${encodeURIComponent(user)}`,
                "POST",
                { reason },
                "Account archived.",
              )
            ) {
              setUser("");
              setReason("");
            }
          }}
        >
          <PersonPicker
            labelText="Account"
            value={user}
            onChange={setUser}
            people={dir.people}
            ok={dir.ok}
          />
          <Field
            label="Reason"
            area
            rows={2}
            value={reason}
            onChange={setReason}
            max={300}
            required
          />
          <TwoStep
            danger
            label="Archive this account"
            sure="Yes, archive it"
            disabled={act.busy || !user || reason.trim().length < 3}
            onYes={() =>
              act.run(
                `${B}/archive/${encodeURIComponent(user)}`,
                "POST",
                { reason },
                "Account archived.",
              )
            }
          />
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SubHead
        title={`Archived accounts (${rows.length})`}
        action={<SearchBox label="Find" value={f.query} onChange={f.setQuery} />}
      />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No archived accounts.</Empty>
          ) : (
            <DataTable
              caption="Archived accounts"
              rows={f.shown}
              rowKey={(r) => str(r.id, str(r.userId))}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                {
                  key: "email",
                  head: "Account",
                  cell: (r) => str(r.email),
                  sort: (r) => str(r.email),
                },
                {
                  key: "role",
                  head: "Role",
                  cell: (r) => <ToneBadge text={str(r.role)} tone="neutral" />,
                },
                { key: "reason", head: "Reason", cell: (r) => str(r.reason) },
                {
                  key: "at",
                  head: "Archived",
                  cell: (r) => when(str(r.archivedAt)),
                  sort: (r) => str(r.archivedAt),
                },
                {
                  key: "act",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      label="Restore"
                      sure="Yes, restore"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/archive/${encodeURIComponent(str(r.userId))}/restore`,
                          "POST",
                          undefined,
                          "Account restored.",
                        )
                      }
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- duplicates ---------- */
function DuplicatesTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/duplicates`);
  const act = useAction(() => q.reload());
  const check = useCall<unknown>();
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const pairs = asArr<Rec>(q.data, "pairs", "items");
  const likely = pairs.filter((p) => str(p.level) === "likely").length;
  const found = asArr<Rec>(check.data, "matches", "items", "candidates");
  const checked = check.data !== null;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Pairs to review" value={pairs.length} tone={pairs.length ? "warn" : "ok"} />
        <Figure
          label="Very likely the same person"
          value={likely}
          tone={likely ? "danger" : "ok"}
        />
        <Figure label="Possible" value={pairs.length - likely} />
      </FigureRow>
      <Card title="Before you create an account: is this person already here?">
        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            await check.call(`${B}/duplicates/check`, "POST", {
              email,
              phone: phone || null,
              name: name || null,
            });
          }}
        >
          <Field label="E-mail" type="email" value={email} onChange={setEmail} required />
          <Field label="Phone" value={phone} onChange={setPhone} />
          <Field label="Full name" value={name} onChange={setName} />
          <div className="sm:col-span-3">
            <button className="btn-primary disabled:opacity-50" disabled={check.busy || !email}>
              Check
            </button>
          </div>
        </form>
        {check.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {check.err}
          </p>
        )}
        {checked && !check.err && (
          <div className="mt-3">
            {found.length === 0 ? (
              <Banner tone="ok">No existing account looks like this one.</Banner>
            ) : (
              <Banner tone="warn" title={`${plural(found.length, "possible match")}`}>
                <ul className="mt-1 list-disc pl-5">
                  {found.map((m, i) => (
                    <li key={i}>
                      {nameOf(dir.people, str(m.id, str(m.userId)))} · {first(m.level, "possible")}{" "}
                      · {asArr<string>(m.reasons).join(", ")}
                    </li>
                  ))}
                </ul>
              </Banner>
            )}
          </div>
        )}
      </Card>
      <SubHead title="Pairs the system thinks may be the same person" />
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() =>
          pairs.length === 0 ? (
            <Empty>No duplicate accounts found.</Empty>
          ) : (
            <ul className="space-y-2">
              {pairs.map((p) => {
                const a = str(p.a);
                const b = str(p.b);
                const reasons = asArr<string>(p.reasons);
                return (
                  <li key={`${a}-${b}`} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="min-w-0 font-medium">
                        {nameOf(dir.people, a)} <span className="text-ink/50">and</span>{" "}
                        {nameOf(dir.people, b)}
                      </p>
                      <ToneBadge
                        text={str(p.level)}
                        tone={str(p.level) === "likely" ? "danger" : "warn"}
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink/60">
                      Match score {num(p.score)} ·{" "}
                      {reasons.length ? reasons.map((r) => label(r)).join(", ") : "similar details"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-4">
                      <TwoStep
                        label="They are the same person"
                        sure="Yes, record it"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/duplicates/confirm`,
                            "POST",
                            { a, b },
                            "Recorded for the registry to merge.",
                          )
                        }
                      />
                      <TwoStep
                        label="Not the same person"
                        sure="Yes, dismiss"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(`${B}/duplicates/dismiss`, "POST", { a, b }, "Dismissed.")
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- delegation ---------- */
const ACTIONS = [
  { id: "unlock_account", label: "Unlock an account" },
  { id: "reset_password", label: "Reset a password" },
  { id: "activate_account", label: "Switch an account on" },
  { id: "view_login_history", label: "See sign-in history" },
];
const ACTION_NOTE: Record<string, string> = {
  unlock_account: "Clears failed sign-in attempts.",
  reset_password: "Gives a one-time password to hand over in person.",
  activate_account: "Re-opens a switched-off account.",
  view_login_history: "Shows the last sign-ins and warnings.",
};

function DelegationTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/delegations`);
  const give = useAction(() => q.reload());
  const use = useCall<Rec>();
  const [delegate, setDelegate] = useState("");
  const [actions, setActions] = useState<string[]>([]);
  const [until, setUntil] = useState(toLocalInput(new Date(Date.now() + 7 * 86400000)));
  const [reason, setReason] = useState("");
  const [doing, setDoing] = useState("unlock_account");
  const [target, setTarget] = useState("");
  const rows = asArr<Rec>(q.data, "delegations", "items");
  const received = rows.filter((r) => str(r.direction) === "received" && bool(r.active));
  const given = rows.filter((r) => str(r.direction) === "given");
  const res = rec(use.data);
  const events = asArr<Rec>(res, "events");
  return (
    <div className="space-y-4">
      <Explain title="What delegation is for">
        Lets an administrator give a colleague a narrow, time-limited power, for example unlocking
        accounts while they are away. Every use is recorded and the person who delegated is told.
      </Explain>
      <Cols>
        <Card title="Delegate some of my powers">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await give.run(
                  `${B}/delegations`,
                  "POST",
                  {
                    delegateId: delegate,
                    actions,
                    expiresAt: new Date(until).toISOString(),
                    reason: reason || undefined,
                  },
                  "Delegation started.",
                )
              ) {
                setDelegate("");
                setActions([]);
                setReason("");
              }
            }}
          >
            <PersonPicker
              labelText="Delegate to"
              value={delegate}
              onChange={setDelegate}
              people={dir.people}
              ok={dir.ok}
            />
            <ChipGroup
              labelText="What they may do"
              options={ACTIONS}
              value={actions}
              onChange={setActions}
            />
            {actions.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-ink/70">
                {actions.map((a) => (
                  <li key={a}>{ACTION_NOTE[a]}</li>
                ))}
              </ul>
            )}
            <Field label="Until" type="datetime-local" value={until} onChange={setUntil} required />
            <Field label="Reason (optional)" value={reason} onChange={setReason} max={300} />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={give.busy || !delegate || actions.length === 0}
            >
              Delegate
            </button>
            <Notice msg={give.msg} err={give.err} />
          </form>
        </Card>
        <Card title="Use a power someone delegated to me">
          {received.length === 0 ? (
            <Hint>No one has delegated anything to you right now.</Hint>
          ) : (
            <form
              className="space-y-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                await use.call(`${B}/delegations/act`, "POST", { action: doing, targetId: target });
              }}
            >
              <div>
                <label htmlFor="a58-doing" className="block text-sm font-medium">
                  Action
                </label>
                <select
                  id="a58-doing"
                  className="input mt-1 w-full"
                  value={doing}
                  onChange={(e) => setDoing(e.target.value)}
                >
                  {ACTIONS.filter((a) =>
                    received.some((r) => asArr<string>(r.actions).includes(a.id)),
                  ).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <PersonPicker
                labelText="On this account"
                value={target}
                onChange={setTarget}
                people={dir.people}
                ok={dir.ok}
              />
              <button className="btn-primary disabled:opacity-50" disabled={use.busy || !target}>
                Do it
              </button>
              {use.err && (
                <p role="alert" className="text-sm text-red-700">
                  {use.err}
                </p>
              )}
              {res.temporaryPassword !== undefined && (
                <div className="space-y-2">
                  <Secret value={str(res.temporaryPassword)} labelText="One-time password" />
                  <Hint>{str(res.note)}</Hint>
                </div>
              )}
              {bool(res.unlocked) && (
                <p role="status" className="text-sm text-green-800">
                  Account unlocked.
                </p>
              )}
              {bool(res.active) && (
                <p role="status" className="text-sm text-green-800">
                  Account switched on.
                </p>
              )}
              {events.length > 0 && (
                <Timeline
                  items={events.map((e, i) => ({
                    id: String(i),
                    at: str(e.createdAt),
                    title: label(str(e.kind)),
                    note: first(e.deviceLabel),
                    tone: str(e.kind) === "login_failed" ? "danger" : "neutral",
                  }))}
                />
              )}
            </form>
          )}
        </Card>
      </Cols>
      <SubHead title="Delegations I gave and received" />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No delegations yet.</Empty>
          ) : (
            <DataTable
              caption="Delegations"
              rows={[...given, ...rows.filter((r) => str(r.direction) !== "given")]}
              rowKey={(r) => str(r.id)}
              columns={[
                {
                  key: "dir",
                  head: "",
                  cell: (r) => <ToneBadge text={str(r.direction)} tone="neutral" />,
                },
                {
                  key: "who",
                  head: "Person",
                  cell: (r) =>
                    nameOf(
                      dir.people,
                      str(str(r.direction) === "given" ? r.delegateId : r.delegatorId),
                    ),
                },
                {
                  key: "what",
                  head: "Powers",
                  cell: (r) =>
                    asArr<string>(r.actions)
                      .map((a) => label(a))
                      .join(", "),
                },
                {
                  key: "until",
                  head: "Until",
                  cell: (r) => when(str(r.expiresAt)),
                  sort: (r) => str(r.expiresAt),
                },
                {
                  key: "state",
                  head: "State",
                  cell: (r) => (
                    <Dot
                      tone={bool(r.active) ? "ok" : "neutral"}
                      text={bool(r.active) ? "Active" : r.revokedAt ? "Withdrawn" : "Ended"}
                    />
                  ),
                },
                {
                  key: "act",
                  head: "",
                  cell: (r) =>
                    bool(r.active) ? (
                      <TwoStep
                        danger
                        label="Withdraw"
                        sure="Yes, withdraw"
                        onYes={() =>
                          give.run(
                            `${B}/delegations/${encodeURIComponent(str(r.id))}/revoke`,
                            "POST",
                            undefined,
                            "Withdrawn.",
                          )
                        }
                      />
                    ) : null,
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- recovery ---------- */
const CHECKS = [
  { id: "id_document_seen", label: "I saw their ID document" },
  { id: "student_or_staff_number_matches", label: "Their student or staff number matches" },
  {
    id: "security_question_or_callback",
    label: "They passed a security question or I called them back",
  },
  { id: "request_not_from_third_party", label: "The request came from them, not someone else" },
];

function RecoveryTab({ dir }: { dir: Dir }) {
  const pending = useGet<unknown>(`${B}/recovery`);
  const [history, setHistory] = useState(false);
  const past = useGet<unknown>(history ? `${B}/recovery?history=1` : null);
  const open = useAction(() => pending.reload());
  const decide = useCall<Rec>();
  const [target, setTarget] = useState("");
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const rows = asArr<Rec>(pending.data, "requests", "items");
  const all = CHECKS.every((c) => ticks[c.id]);
  const issued = decide.data;
  return (
    <div className="space-y-4">
      <Explain title="Two people are always involved">
        One person checks identity and opens the request; a different person approves it. The
        approver gets a one-time password to hand over in person or by phone. The person must change
        it at sign-in.
      </Explain>
      <Cols>
        <Card title="Open a recovery request">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await open.run(
                  `${B}/recovery`,
                  "POST",
                  { targetUserId: target, checks: ticks, reason },
                  "Request opened. A second person must approve it.",
                )
              ) {
                setTarget("");
                setTicks({});
                setReason("");
              }
            }}
          >
            <PersonPicker
              labelText="Whose account"
              value={target}
              onChange={setTarget}
              people={dir.people}
              ok={dir.ok}
            />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Identity checks (all four are needed)</legend>
              {CHECKS.map((c) => (
                <label key={c.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!!ticks[c.id]}
                    onChange={(e) => setTicks((t) => ({ ...t, [c.id]: e.target.checked }))}
                  />
                  {c.label}
                </label>
              ))}
            </fieldset>
            <Field
              label="What happened"
              area
              rows={3}
              value={reason}
              onChange={setReason}
              max={500}
              required
              hint="At least 10 characters."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={open.busy || !target || !all || reason.trim().length < 10}
            >
              Open request
            </button>
            <Notice msg={open.msg} err={open.err} />
          </form>
        </Card>
        <Card title={`Waiting for a decision (${rows.length})`}>
          <Loaded q={pending} empty={<Empty>Nothing is waiting.</Empty>}>
            {() =>
              rows.length === 0 ? (
                <Empty>Nothing is waiting.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => (
                    <li key={str(r.id)} className="border border-line p-3 text-sm">
                      <p className="font-medium">{nameOf(dir.people, str(r.targetUserId))}</p>
                      <p className="text-xs text-ink/60">
                        Opened {when(str(r.createdAt))} by{" "}
                        {nameOf(dir.people, str(r.requestedById))}
                        {bool(r.lapsed) && " · lapsed"}
                      </p>
                      <p className="mt-1">{str(r.reason)}</p>
                      <div className="mt-2 flex flex-wrap gap-4">
                        <TwoStep
                          label="Approve and issue a one-time password"
                          sure="Yes, approve"
                          disabled={decide.busy}
                          onYes={async () => {
                            const out = await decide.call(
                              `${B}/recovery/${encodeURIComponent(str(r.id))}/approve`,
                              "POST",
                            );
                            if (out) pending.reload();
                          }}
                        />
                        <TwoStep
                          danger
                          label="Reject"
                          sure="Yes, reject"
                          disabled={decide.busy}
                          onYes={async () => {
                            const out = await decide.call(
                              `${B}/recovery/${encodeURIComponent(str(r.id))}/reject`,
                              "POST",
                            );
                            if (out) pending.reload();
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          {decide.err && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {decide.err}
            </p>
          )}
          {issued && rec(issued).temporaryPassword !== undefined && (
            <div className="mt-3 space-y-2">
              <Secret value={str(rec(issued).temporaryPassword)} labelText="One-time password" />
              <Banner tone="warn">{str(rec(issued).note)}</Banner>
            </div>
          )}
        </Card>
      </Cols>
      <Segmented
        name="Recovery history"
        value={history ? "yes" : "no"}
        onChange={(v) => setHistory(v === "yes")}
        options={[
          { id: "no", label: "Hide history" },
          { id: "yes", label: "Show history" },
        ]}
      />
      {history && (
        <Loaded q={past}>
          {() => {
            const hist = asArr<Rec>(past.data, "requests", "items");
            return hist.length === 0 ? (
              <Empty>No earlier requests.</Empty>
            ) : (
              <DataTable
                caption="Recovery request history"
                rows={hist}
                rowKey={(r) => str(r.id)}
                initialSort={{ key: "at", dir: -1 }}
                columns={[
                  {
                    key: "who",
                    head: "Account",
                    cell: (r) => nameOf(dir.people, str(r.targetUserId)),
                  },
                  {
                    key: "status",
                    head: "Outcome",
                    cell: (r) => <ToneBadge text={str(r.status)} />,
                  },
                  {
                    key: "by",
                    head: "Opened by",
                    cell: (r) => nameOf(dir.people, str(r.requestedById)),
                  },
                  {
                    key: "at",
                    head: "When",
                    cell: (r) => when(str(r.createdAt)),
                    sort: (r) => str(r.createdAt),
                  },
                ]}
              />
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

export default function AdminAccessDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.access.tab", "sessions");
  const dir = useDirectory();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Access desk"
        intro="Control how people sign in and what happens when something goes wrong: session limits, two-step sign-in for administrators, password rules, temporary and archived accounts, duplicates, delegation and account recovery."
      />
      <div className="mt-4">
        <PortalSection title="Accounts and access">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Access desk sections" />
          <TabPanel id={tab}>
            {tab === "sessions" && <SessionsTab dir={dir} />}
            {tab === "mfa" && <MfaTab dir={dir} />}
            {tab === "policy" && <PolicyTab />}
            {tab === "temp" && <TempTab dir={dir} />}
            {tab === "archive" && <ArchiveTab dir={dir} />}
            {tab === "dups" && <DuplicatesTab dir={dir} />}
            {tab === "delegate" && <DelegationTab dir={dir} />}
            {tab === "recovery" && <RecoveryTab dir={dir} />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
