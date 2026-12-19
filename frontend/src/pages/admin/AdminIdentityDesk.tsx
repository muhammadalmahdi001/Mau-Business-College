// A58 IAM — the identity desk: invitations, single sign-on providers and linked accounts, two-step rules for course managers and assessors, observer (guardian and sponsor) access,
// joiner and leaver checklists, systems signed out when someone logs out, and the recovery watch list.
// Real routes (under /registry-iam37): GET|POST /invitations, POST /invitations/:id/revoke, GET|POST /idp, POST /idp/:id/discover|/idp/:id/enabled, GET /idp/linked/:id, POST /idp/links/:id/unlink,
// GET|POST /staff-mfa, GET /staff-mfa/course-managers|/staff-mfa/assessors, POST /observers/grants|/observers/grants/:id/revoke, GET /observers/accounts/:id/grants,
// POST /lifecycle/:id/onboard|/lifecycle/:id/offboard|/lifecycle/:id/task, GET /lifecycle/:id/onboarding|/lifecycle/:id/offboarding,
// GET|POST /logout-targets, POST /logout-targets/:id/active|/logout-targets/deliver-now, GET /logout-targets/status, GET /recovery-watch, POST /abuse-challenge/switch.
// The server decides who may act. Replaces generated forms for IAM003–IAM045 (identity side).
import { useState } from "react";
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
  Card,
  Field,
  Figure,
  FigureRow,
  Meter,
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
  Steps,
  TagInput,
  Toggle,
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
  Choose,
  Dot,
  Explain,
  PersonPicker,
  nameOf,
  useDirectory,
  type Person,
} from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-iam37";
const TABS = [
  { id: "invite", label: "Invitations" },
  { id: "sso", label: "Single sign-on" },
  { id: "staff", label: "Staff two-step" },
  { id: "observer", label: "Observer access" },
  { id: "life", label: "Joiners and leavers" },
  { id: "logout", label: "Sign-out targets" },
  { id: "watch", label: "Recovery watch" },
];
type Dir = { people: Person[]; ok: boolean | null };
const INVITE_ROLES = [
  "STUDENT",
  "TRAINER",
  "OBSERVER",
  "EMPLOYER",
  "EXTERNAL_EXAMINER",
  "ALUMNUS",
].map((r) => ({ id: r, label: label(r) }));

/* ---------- invitations ---------- */
function InviteTab() {
  const q = useGet<unknown>(`${B}/invitations`);
  const act = useAction(() => q.reload());
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("STUDENT");
  const [note, setNote] = useState("");
  const [course, setCourse] = useState("");
  const rows = asArr<Rec>(q.data, "invitations", "items");
  const f = useFilter(rows, (r) => `${str(r.email)} ${str(r.role)}`);
  const open = rows.filter((r) => str(r.status, "pending") === "pending").length;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Invitations sent" value={rows.length} />
        <Figure label="Waiting to be accepted" value={open} tone={open ? "warn" : "ok"} />
        <Figure
          label="Accepted"
          value={rows.filter((r) => str(r.status) === "accepted" || !!r.acceptedAt).length}
          tone="ok"
        />
      </FigureRow>
      <Card title="Invite someone to the college">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/invitations`,
                "POST",
                { email, role, note: note || undefined, courseId: course || undefined },
                "Invitation sent.",
              )
            ) {
              setEmail("");
              setNote("");
              setCourse("");
            }
          }}
        >
          <Field label="E-mail address" type="email" value={email} onChange={setEmail} required />
          <Choose labelText="They join as" value={role} onChange={setRole} options={INVITE_ROLES} />
          {role === "STUDENT" && (
            <Field
              label="Course id (optional)"
              value={course}
              onChange={setCourse}
              hint="They are enrolled in it when they accept."
            />
          )}
          <Field
            label="Message (optional)"
            area
            rows={2}
            value={note}
            onChange={setNote}
            max={300}
          />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !email}>
            Send invitation
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <SearchBox label="Find an invitation" value={f.query} onChange={f.setQuery} />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No invitations.</Empty>
          ) : (
            <DataTable
              caption="Invitations"
              rows={f.shown}
              rowKey={(r) => str(r.id)}
              pageSize={12}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                { key: "e", head: "Sent to", cell: (r) => str(r.email), sort: (r) => str(r.email) },
                { key: "r", head: "Role", cell: (r) => label(str(r.role)) },
                {
                  key: "s",
                  head: "Status",
                  cell: (r) => (
                    <ToneBadge
                      text={str(
                        r.status,
                        r.acceptedAt ? "accepted" : r.revokedAt ? "revoked" : "pending",
                      )}
                    />
                  ),
                },
                {
                  key: "x",
                  head: "Expires",
                  cell: (r) => (r.expiresAt ? when(str(r.expiresAt)) : "—"),
                },
                {
                  key: "at",
                  head: "Sent",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
                {
                  key: "a",
                  head: "",
                  cell: (r) =>
                    !r.acceptedAt && !r.revokedAt ? (
                      <TwoStep
                        danger
                        label="Withdraw"
                        sure="Yes, withdraw"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/invitations/${encodeURIComponent(str(r.id))}/revoke`,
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

/* ---------- single sign-on ---------- */
function SsoTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/idp`);
  const act = useAction(() => q.reload());
  const disc = useCall<Rec>();
  const [f, setF] = useState({
    name: "",
    issuer: "",
    clientId: "",
    env: "",
    authUrl: "",
    tokenUrl: "",
    role: "STUDENT",
  });
  const [domains, setDomains] = useState<string[]>([]);
  const [auto, setAuto] = useState(false);
  const [who, setWho] = useState("");
  const linked = useGet<unknown>(who ? `${B}/idp/linked/${encodeURIComponent(who)}` : null, [who]);
  const unlink = useAction(() => linked.reload());
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const rows = asArr<Rec>(q.data, "providers", "items");
  const links2 = asArr<Rec>(linked.data);
  const https = (u: string) => /^https:\/\//.test(u.trim());
  const ok =
    f.name.trim() &&
    https(f.issuer) &&
    f.clientId.trim() &&
    f.env.trim() &&
    https(f.authUrl) &&
    https(f.tokenUrl);
  return (
    <div className="space-y-4">
      <Explain title="What single sign-on does">
        People sign in with their school or company account instead of a separate password. Add a
        provider, check it, then switch it on.
      </Explain>
      <Fold title="Add a sign-on provider" open={rows.length === 0}>
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/idp`,
                "POST",
                {
                  name: f.name,
                  issuer: f.issuer.trim(),
                  clientId: f.clientId,
                  clientSecretEnv: f.env,
                  authUrl: f.authUrl.trim(),
                  tokenUrl: f.tokenUrl.trim(),
                  allowedDomains: domains,
                  defaultRole: f.role,
                  autoProvision: auto,
                },
                "Provider added. Check it, then switch it on.",
              )
            )
              setF({
                name: "",
                issuer: "",
                clientId: "",
                env: "",
                authUrl: "",
                tokenUrl: "",
                role: "STUDENT",
              });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name people see" value={f.name} onChange={set("name")} required />
            <Field
              label="Issuer address"
              type="url"
              value={f.issuer}
              onChange={set("issuer")}
              required
              hint="Must start with https://."
            />
            <Field label="Client id" value={f.clientId} onChange={set("clientId")} required />
            <Field
              label="Server setting that holds the secret"
              value={f.env}
              onChange={set("env")}
              required
              hint="The name only, never the secret itself."
            />
            <Field
              label="Sign-in address"
              type="url"
              value={f.authUrl}
              onChange={set("authUrl")}
              required
            />
            <Field
              label="Token address"
              type="url"
              value={f.tokenUrl}
              onChange={set("tokenUrl")}
              required
            />
          </div>
          <TagInput
            label="E-mail domains allowed"
            tags={domains}
            onChange={setDomains}
            hint="For example school.ac.ke. Leave empty to allow any."
          />
          <Choose
            labelText="New accounts get the role"
            value={f.role}
            onChange={set("role")}
            options={INVITE_ROLES}
          />
          <Toggle
            label="Create an account the first time someone signs in"
            hint="Off means only people already in the college can use it."
            on={auto}
            onChange={setAuto}
          />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !ok}>
            Add provider
          </button>
        </form>
      </Fold>
      <Notice msg={act.msg} err={act.err || disc.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No sign-on providers yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{str(r.name)}</p>
                      <Dot
                        tone={bool(r.enabled) ? "ok" : "neutral"}
                        text={bool(r.enabled) ? "On" : "Off"}
                      />
                    </div>
                    <p className="mt-1 break-all text-xs text-ink/60">{str(r.issuer)}</p>
                    <p className="mt-1 text-xs text-ink/60">
                      Domains: {asArr<string>(r.allowedDomains).join(", ") || "any"} · New accounts
                      become {label(str(r.defaultRole))} ·{" "}
                      {bool(r.autoProvision) ? "created automatically" : "must already exist"}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        className="btn-secondary disabled:opacity-50"
                        disabled={disc.busy}
                        onClick={() =>
                          disc.call(`${B}/idp/${encodeURIComponent(id)}/discover`, "POST")
                        }
                      >
                        Check it works
                      </button>
                      <Toggle
                        label={bool(r.enabled) ? "Switched on" : "Switched off"}
                        on={bool(r.enabled)}
                        disabled={act.busy}
                        onChange={(on) =>
                          act.run(
                            `${B}/idp/${encodeURIComponent(id)}/enabled`,
                            "POST",
                            { enabled: on },
                            on ? "Switched on." : "Switched off.",
                          )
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
      {disc.data && (
        <Banner tone="ok" title="The provider answered">
          {Object.keys(rec(disc.data)).length
            ? `It reported ${Object.keys(rec(disc.data)).slice(0, 5).join(", ")}.`
            : "The address is reachable."}
        </Banner>
      )}
      <SubHead title="Accounts linked to a person" />
      <PersonPicker
        labelText="Person"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
      />
      <Notice msg={unlink.msg} err={unlink.err} />
      {who && (
        <Loaded q={linked}>
          {() =>
            links2.length === 0 ? (
              <Empty>No outside account is linked.</Empty>
            ) : (
              <DataTable
                caption="Linked accounts"
                rows={links2}
                rowKey={(r) => str(r.id)}
                columns={[
                  { key: "e", head: "Outside e-mail", cell: (r) => str(r.email) },
                  { key: "l", head: "Linked", cell: (r) => when(str(r.linkedAt)) },
                  {
                    key: "u",
                    head: "Last used",
                    cell: (r) => (r.lastLoginAt ? when(str(r.lastLoginAt)) : "never"),
                  },
                  {
                    key: "x",
                    head: "",
                    cell: (r) => (
                      <TwoStep
                        danger
                        label="Unlink"
                        sure="Yes, unlink"
                        disabled={unlink.busy}
                        onYes={() =>
                          unlink.run(
                            `${B}/idp/links/${encodeURIComponent(str(r.id))}/unlink`,
                            "POST",
                            undefined,
                            "Unlinked.",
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
      )}
    </div>
  );
}

/* ---------- staff two-step ---------- */
function StaffTab({ dir }: { dir: Dir }) {
  const pol = useGet<Rec>(`${B}/staff-mfa`);
  const mgr = useGet<unknown>(`${B}/staff-mfa/course-managers`);
  const asr = useGet<unknown>(`${B}/staff-mfa/assessors`);
  const save = useAction(() => pol.reload());
  const [managers, setManagers] = useState<boolean | null>(null);
  const [assessors, setAssessors] = useState<boolean | null>(null);
  const [grace, setGrace] = useState("");
  const p = rec(pol.data);
  const m = managers ?? bool(p.courseManagers);
  const a = assessors ?? bool(p.assessors);
  const g = grace !== "" ? grace : str(first(p.graceDays, "14"));
  const mRows = asArr<Rec>(mgr.data, "managers", "items", "missing");
  const aRows = asArr<Rec>(asr.data, "missing", "items", "assessors");
  const dirty = managers !== null || assessors !== null || grace !== "";
  const table = (name: string, rows: Rec[]) =>
    rows.length === 0 ? (
      <Empty>Everyone in this group has two-step sign-in.</Empty>
    ) : (
      <DataTable
        caption={name}
        rows={rows}
        rowKey={(r, i) => str(first(r.id, r.userId), String(i))}
        pageSize={8}
        columns={[
          {
            key: "e",
            head: "Account",
            cell: (r) => str(first(r.email, nameOf(dir.people, str(first(r.id, r.userId))))),
          },
          { key: "r", head: "Role", cell: (r) => label(str(r.role)) },
        ]}
      />
    );
  return (
    <div className="space-y-4">
      <Loaded q={pol}>
        {() => (
          <Card title="Who must use two-step sign-in, beyond administrators">
            <form
              className="space-y-4"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (
                  await save.run(
                    `${B}/staff-mfa`,
                    "POST",
                    { courseManagers: m, assessors: a, graceDays: Number(g) },
                    "Saved.",
                  )
                ) {
                  setManagers(null);
                  setAssessors(null);
                  setGrace("");
                  mgr.reload();
                  asr.reload();
                }
              }}
            >
              <Toggle
                label="Course managers"
                hint="Trainers who manage a course's content and enrolment."
                on={m}
                onChange={setManagers}
              />
              <Toggle
                label="Assessors"
                hint="Anyone who grades work or runs examinations."
                on={a}
                onChange={setAssessors}
              />
              <NumberField
                label="Grace period"
                value={g}
                onChange={setGrace}
                min={0}
                max={90}
                suffix="days"
                hint="They have this long to set it up before sign-in is blocked."
              />
              <button className="btn-primary disabled:opacity-50" disabled={save.busy || !dirty}>
                Save rules
              </button>
              <Notice msg={save.msg} err={save.err} />
            </form>
          </Card>
        )}
      </Loaded>
      <Cols>
        <div className="space-y-2">
          <SubHead title={`Course managers without it (${mRows.length})`} />
          <Loaded q={mgr}>{() => table("Course managers without two-step sign-in", mRows)}</Loaded>
        </div>
        <div className="space-y-2">
          <SubHead title={`Assessors without it (${aRows.length})`} />
          <Loaded q={asr}>{() => table("Assessors without two-step sign-in", aRows)}</Loaded>
        </div>
      </Cols>
    </div>
  );
}

/* ---------- observers ---------- */
function ObserverTab({ dir }: { dir: Dir }) {
  const [obs, setObs] = useState("");
  const [scope, setScope] = useState("course");
  const [courseId, setCourseId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [until, setUntil] = useState(toLocalInput(new Date(Date.now() + 90 * 86400000)));
  const q = useGet<unknown>(
    obs ? `${B}/observers/accounts/${encodeURIComponent(obs)}/grants` : null,
    [obs],
  );
  const act = useAction(() => q.reload());
  const rows = asArr<Rec>(q.data);
  const ok = obs && (scope === "course" ? courseId.trim() : studentId.trim()) && until;
  return (
    <div className="space-y-4">
      <Explain title="Observers">
        An observer account (a guardian, sponsor or inspector) can only look. It sees one course or
        one learner, until the date you set.
      </Explain>
      <PersonPicker
        labelText="Observer account"
        value={obs}
        onChange={setObs}
        people={dir.people}
        ok={dir.ok}
        roles={["OBSERVER"]}
      />
      {obs && (
        <>
          <Card title="Give this observer access">
            <form
              className="space-y-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (
                  await act.run(
                    `${B}/observers/grants`,
                    "POST",
                    {
                      userId: obs,
                      scope,
                      courseId: scope === "course" ? courseId : undefined,
                      studentId: scope === "student" ? studentId : undefined,
                      expiresAt: new Date(until).toISOString(),
                    },
                    "Access given.",
                  )
                ) {
                  setCourseId("");
                  setStudentId("");
                }
              }}
            >
              <Choose
                labelText="They may see"
                value={scope}
                onChange={setScope}
                options={[
                  { id: "course", label: "A whole course" },
                  { id: "student", label: "One learner" },
                ]}
              />
              {scope === "course" ? (
                <Field label="Course id" value={courseId} onChange={setCourseId} required />
              ) : (
                <Field label="Student id" value={studentId} onChange={setStudentId} required />
              )}
              <Field
                label="Until"
                type="datetime-local"
                value={until}
                onChange={setUntil}
                required
              />
              <button className="btn-primary disabled:opacity-50" disabled={act.busy || !ok}>
                Give access
              </button>
              <Notice msg={act.msg} err={act.err} />
            </form>
          </Card>
          <SubHead title="What this observer can see" />
          <Loaded q={q}>
            {() =>
              rows.length === 0 ? (
                <Empty>No access has been given.</Empty>
              ) : (
                <DataTable
                  caption="Observer access"
                  rows={rows}
                  rowKey={(r) => str(r.id)}
                  columns={[
                    {
                      key: "s",
                      head: "Sees",
                      cell: (r) =>
                        str(r.scope) === "course"
                          ? `Course ${str(r.courseId).slice(0, 8)}`
                          : `Learner ${str(r.studentId).slice(0, 8)}`,
                    },
                    {
                      key: "u",
                      head: "Until",
                      cell: (r) => when(str(r.expiresAt)),
                      sort: (r) => str(r.expiresAt),
                    },
                    {
                      key: "st",
                      head: "State",
                      cell: (r) => (
                        <Dot
                          tone={
                            r.revokedAt
                              ? "neutral"
                              : (inDays(str(r.expiresAt)) ?? 1) < 0
                                ? "warn"
                                : "ok"
                          }
                          text={
                            r.revokedAt
                              ? "Withdrawn"
                              : (inDays(str(r.expiresAt)) ?? 1) < 0
                                ? "Ended"
                                : "Active"
                          }
                        />
                      ),
                    },
                    {
                      key: "x",
                      head: "",
                      cell: (r) =>
                        !r.revokedAt ? (
                          <TwoStep
                            danger
                            label="Withdraw"
                            sure="Yes, withdraw"
                            disabled={act.busy}
                            onYes={() =>
                              act.run(
                                `${B}/observers/grants/${encodeURIComponent(str(r.id))}/revoke`,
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
        </>
      )}
    </div>
  );
}

/* ---------- joiners and leavers ---------- */
function Board({ who, kind }: { who: string; kind: "onboarding" | "offboarding" }) {
  const q = useGet<unknown>(`${B}/lifecycle/${encodeURIComponent(who)}/${kind}`, [who, kind]);
  const act = useAction(() => q.reload());
  const tasks = asArr<Rec>(q.data, "tasks", "items");
  const done = tasks.filter((t) => bool(t.done) || bool(t.skipped) || !!t.completedAt).length;
  return (
    <Loaded q={q}>
      {() =>
        tasks.length === 0 ? (
          <Empty>No {kind} checklist has been started for this person.</Empty>
        ) : (
          <div className="space-y-3">
            <Meter value={done} max={tasks.length} label={`${label(kind)} progress`} />
            <p className="text-sm">
              {done} of {tasks.length} steps done.
            </p>
            <Steps
              items={tasks.map((t, i) => ({
                id: str(first(t.key, t.id), String(i)),
                title: str(first(t.label, t.title, t.key)),
                note: bool(t.skipped) ? "Skipped" : str(t.note),
                state:
                  bool(t.done) || !!t.completedAt || bool(t.skipped)
                    ? "done"
                    : i ===
                        tasks.findIndex(
                          (x) => !(bool(x.done) || !!x.completedAt || bool(x.skipped)),
                        )
                      ? "current"
                      : "open",
              }))}
            />
            <ul className="divide-y divide-line border border-line bg-white">
              {tasks
                .filter((t) => !(bool(t.done) || !!t.completedAt || bool(t.skipped)))
                .map((t) => (
                  <li
                    key={str(t.key)}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm"
                  >
                    <span>{str(first(t.label, t.title, t.key))}</span>
                    <span className="flex gap-3">
                      <button
                        className="text-sm underline"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/lifecycle/${encodeURIComponent(who)}/task`,
                            "POST",
                            { kind, key: str(t.key), skip: false },
                            "Done.",
                          )
                        }
                      >
                        Mark done
                      </button>
                      <button
                        className="text-sm underline"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/lifecycle/${encodeURIComponent(who)}/task`,
                            "POST",
                            { kind, key: str(t.key), skip: true },
                            "Skipped.",
                          )
                        }
                      >
                        Skip
                      </button>
                    </span>
                  </li>
                ))}
            </ul>
            <Notice msg={act.msg} err={act.err} />
          </div>
        )
      }
    </Loaded>
  );
}

function LifeTab({ dir }: { dir: Dir }) {
  const [who, setWho] = useState("");
  const [view, setView] = useState<"onboarding" | "offboarding">("onboarding");
  const [succ, setSucc] = useState("");
  const [why, setWhy] = useState("");
  const [n, setN] = useState(0);
  const start = useAction(() => setN((x) => x + 1));
  return (
    <div className="space-y-4">
      <PersonPicker
        labelText="Person"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
      />
      {who && (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={view === "onboarding"}
              className={`min-h-[40px] border px-3 text-sm ${view === "onboarding" ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
              onClick={() => setView("onboarding")}
            >
              Joining
            </button>
            <button
              type="button"
              aria-pressed={view === "offboarding"}
              className={`min-h-[40px] border px-3 text-sm ${view === "offboarding" ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
              onClick={() => setView("offboarding")}
            >
              Leaving
            </button>
          </div>
          {view === "onboarding" ? (
            <Card title="Start the joining checklist">
              <p className="text-sm">
                Creates the steps for a new staff member: account set up, two-step sign-in, role
                access, privacy training.
              </p>
              <div className="mt-2">
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={start.busy}
                  onClick={() =>
                    start.run(
                      `${B}/lifecycle/${encodeURIComponent(who)}/onboard`,
                      "POST",
                      undefined,
                      "Checklist started.",
                    )
                  }
                >
                  Start
                </button>
              </div>
            </Card>
          ) : (
            <Card title="Start the leaving checklist" tone="warn">
              <div className="space-y-3">
                <PersonPicker
                  labelText="Who takes over their work"
                  value={succ}
                  onChange={setSucc}
                  people={dir.people}
                  ok={dir.ok}
                  hint="Optional. Their courses and open tasks go to this person."
                />
                <Field label="Reason" value={why} onChange={setWhy} max={300} />
                <TwoStep
                  danger
                  label="Start the leaving checklist"
                  sure="Yes, start"
                  disabled={start.busy}
                  onYes={() =>
                    start.run(
                      `${B}/lifecycle/${encodeURIComponent(who)}/offboard`,
                      "POST",
                      { successorId: succ || undefined, reason: why },
                      "Checklist started.",
                    )
                  }
                />
              </div>
            </Card>
          )}
          <Notice msg={start.msg} err={start.err} />
          <Board key={`${who}-${view}-${n}`} who={who} kind={view} />
        </>
      )}
    </div>
  );
}

/* ---------- sign-out targets ---------- */
function LogoutTab() {
  const q = useGet<unknown>(`${B}/logout-targets`);
  const st = useGet<Rec>(`${B}/logout-targets/status`);
  const act = useAction(() => {
    q.reload();
    st.reload();
  });
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [env, setEnv] = useState("");
  const rows = asArr<Rec>(q.data, "targets", "items");
  const s = rec(st.data);
  return (
    <div className="space-y-4">
      <Explain title="Signing out everywhere">
        When someone signs out of the college, other systems (the library, the exam system) can be
        told too. Each target below is told over a signed message.
      </Explain>
      <Loaded q={st}>
        {() => (
          <FigureRow>
            <Figure label="Targets" value={rows.length} />
            <Figure
              label="Waiting to be told"
              value={num(first(s.pending, s.queued))}
              tone={num(first(s.pending, s.queued)) ? "warn" : "ok"}
            />
            <Figure
              label="Failed"
              value={num(first(s.failed, s.dead))}
              tone={num(first(s.failed, s.dead)) ? "danger" : "ok"}
            />
            <Figure label="Told successfully" value={num(first(s.delivered, s.sent))} tone="ok" />
          </FigureRow>
        )}
      </Loaded>
      <Cols>
        <Card title="Add a system to tell">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/logout-targets`,
                  "POST",
                  { name, url: url.trim(), secretEnv: env },
                  "Added.",
                )
              ) {
                setName("");
                setUrl("");
                setEnv("");
              }
            }}
          >
            <Field label="Name" value={name} onChange={setName} required />
            <Field
              label="Address"
              type="url"
              value={url}
              onChange={setUrl}
              required
              hint="Must start with https://."
            />
            <Field
              label="Server setting that holds the signing secret"
              value={env}
              onChange={setEnv}
              required
              hint="The name only."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || !name || !/^https:\/\//.test(url.trim()) || !env}
            >
              Add target
            </button>
          </form>
        </Card>
        <Card title="Tell them now">
          <p className="text-sm">
            Sends any waiting sign-out messages straight away instead of at the next timer.
          </p>
          <div className="mt-2">
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy}
              onClick={() => act.run(`${B}/logout-targets/deliver-now`, "POST", undefined, "Sent.")}
            >
              Deliver now
            </button>
          </div>
        </Card>
      </Cols>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No targets yet.</Empty>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{str(r.name)}</p>
                    <p className="break-all text-xs text-ink/60">{str(r.url)}</p>
                  </div>
                  <Toggle
                    label={bool(r.active) ? "On" : "Off"}
                    on={bool(r.active)}
                    disabled={act.busy}
                    onChange={(on) =>
                      act.run(
                        `${B}/logout-targets/${encodeURIComponent(str(r.id))}/active`,
                        "POST",
                        { active: on },
                        on ? "On." : "Off.",
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- recovery watch ---------- */
function WatchTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/recovery-watch`);
  const act = useAction();
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <Explain title="Recovery watch">
        Accounts that were recovered in the last 72 hours. Watch them for odd activity: a recovery
        can be a takeover in disguise.
      </Explain>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No accounts were recovered in the last three days.</Empty>
          ) : (
            <DataTable
              caption="Recently recovered accounts"
              rows={rows}
              rowKey={(r, i) => `${str(r.targetUserId)}-${i}`}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                { key: "u", head: "Account", cell: (r) => nameOf(dir.people, str(r.targetUserId)) },
                {
                  key: "at",
                  head: "Recovered",
                  cell: (r) => when(str(r.completedAt)),
                  sort: (r) => str(r.completedAt),
                },
                {
                  key: "h",
                  head: "Hours ago",
                  align: "right",
                  cell: (r) =>
                    Math.round((Date.now() - new Date(str(r.completedAt)).getTime()) / 3600000),
                },
              ]}
            />
          )
        }
      </Loaded>
      <Card title="Extra challenge for sign-in abuse" tone="warn">
        <p className="text-sm">
          Adds a human check at sign-in when many wrong passwords are tried. Switch on during an
          attack.
        </p>
        <div className="mt-3 flex gap-3">
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              act.run(`${B}/abuse-challenge/switch`, "POST", { on: true }, "Challenge is on.")
            }
          >
            Switch on
          </button>
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              act.run(`${B}/abuse-challenge/switch`, "POST", { on: false }, "Challenge is off.")
            }
          >
            Switch off
          </button>
        </div>
        <div className="mt-2">
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Hint>
        People appear here for 72 hours after a recovery. {plural(rows.length, "account")} now.
      </Hint>
    </div>
  );
}

export default function AdminIdentityDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.identity.tab", "invite");
  const dir = useDirectory();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Identity desk"
        intro="Bring people in and let them out safely: invitations, single sign-on, two-step rules for staff, observer access, joiner and leaver checklists and the systems told when someone signs out."
      />
      <div className="mt-4">
        <PortalSection title="Identity">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Identity desk sections" />
          <TabPanel id={tab}>
            {tab === "invite" && <InviteTab />}
            {tab === "sso" && <SsoTab dir={dir} />}
            {tab === "staff" && <StaffTab dir={dir} />}
            {tab === "observer" && <ObserverTab dir={dir} />}
            {tab === "life" && <LifeTab dir={dir} />}
            {tab === "logout" && <LogoutTab />}
            {tab === "watch" && <WatchTab dir={dir} />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
