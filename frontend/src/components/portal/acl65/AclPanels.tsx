// A65 ACL — Access operations: letting a grant pass down (or not), blocking one person from one thing, lending a grant to someone else, renewing grants that are about to end,
// approving changes to grants, and emergency access that must be reviewed afterwards.
// Real routes (under /access-ops): GET /inheritance, PUT /inheritance/:grantId, GET|POST /denials, DELETE /denials/:id, GET|POST /delegations, DELETE /delegations/:id,
// GET /expiring, POST /expiring/remind, POST /grants/:id/renew, GET|POST /changes, POST /changes/:id/decide, GET|POST /emergency, POST /emergency/:id/close, POST /emergency/:id/review.
// Reads GET /access-scope/grants?userId= to list a person’s grants.  Scope items offered: programme, unit and assessment (cohort and content grants are listed but cannot be picked here).
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp, dayOnly } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useUnitOptions } from "../ui61";
import { Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { useProgrammes } from "../cmp64/MapPanels";
import { AssessmentChoice } from "../grd64/grdShared";
import { O } from "./aclRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const PERM = [
  { id: "view", label: "View" },
  { id: "manage", label: "Manage" },
  { id: "grade", label: "Grade" },
  { id: "moderate", label: "Moderate" },
];
const SCOPE = [
  { id: "programme", label: "A programme" },
  { id: "unit", label: "A unit" },
  { id: "assessment", label: "An assessment" },
];
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const futureIso = (v: string) => (v ? new Date(`${v}T23:59:00`).toISOString() : "");
const todayStr = () => new Date().toISOString().slice(0, 10);

function ScopePick({
  type,
  value,
  onChange,
}: {
  type: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const units = useUnitOptions();
  const progs = useProgrammes();
  if (type === "unit")
    return (
      <Choose1
        label="Which unit?"
        value={value}
        onChange={onChange}
        options={units.options}
        none="Choose…"
        wide
      />
    );
  if (type === "programme")
    return (
      <Choose1
        label="Which programme?"
        value={value}
        onChange={onChange}
        options={progs.options}
        none="Choose…"
        wide
      />
    );
  return <AssessmentChoice value={value} onChange={onChange} />;
}

function useNames() {
  const dir = useDirectory();
  return { dir, name: (id: string) => dir.people.find((p) => p.id === id)?.email ?? "Someone" };
}

/** Lists one person’s grants so one can be chosen without knowing its id. */
function GrantChoice({
  userId,
  value,
  onChange,
  label = "Which of their grants?",
}: {
  userId: string;
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const g = useGet<unknown>(
    userId ? `/access-scope/grants?userId=${encodeURIComponent(userId)}&status=active` : null,
    [userId],
  );
  const options = rowsOf(g.data, "items", "grants").map((x) => ({
    id: str(x.id),
    label: `${PERM.find((p) => p.id === str(x.permission))?.label ?? str(x.permission)} on ${str(x.scopeType)} ${str(x.scopeName ?? x.scopeLabel ?? "")}${str(x.expiresAt) ? ` (until ${dayOnly(str(x.expiresAt))})` : ""}`,
  }));
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      none={
        !userId
          ? "Choose the person first"
          : g.busy
            ? "Loading…"
            : options.length
              ? "Choose…"
              : "This person has no active grants"
      }
      wide
    />
  );
}

export function InheritancePanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(O.getInheritance, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const { dir, name } = useNames();
  const [user, setUser] = useState("");
  const [grant, setGrant] = useState("");
  const rows = rowsOf(list.data, "items");
  return (
    <div className="space-y-4">
      <Banner>
        Normally a grant on a programme also covers its units and assessments. Switch that off for a
        grant that should stay on exactly the one item.
      </Banner>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Section title="Grants that do not pass down">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>Every grant passes down to what is inside it.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.grantId ?? r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {name(str(r.userId))} · {str(r.permission)} on {str(r.scopeType)}
                    </span>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          O.putInheritance(str(r.grantId ?? r.id)),
                          "PUT",
                          { inherit: true },
                          "That grant now passes down.",
                        )
                      }
                    >
                      Let it pass down
                    </Go>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Panel title="Stop a grant passing down">
        <PersonPicker
          labelText="Person"
          value={user}
          onChange={(v) => {
            setUser(v);
            setGrant("");
          }}
          people={dir.people}
          ok={dir.ok}
        />
        <GrantChoice userId={user} value={grant} onChange={setGrant} />
        <TwoStep
          label="Keep this grant to its own item"
          sure="Yes, stop it passing down"
          disabled={!grant}
          onYes={() =>
            void act.run(
              O.putInheritance(grant),
              "PUT",
              { inherit: false },
              "That grant no longer passes down.",
            )
          }
        />
        {!grant && <p className="text-xs text-ink/60">This is off until a grant is chosen.</p>}
      </Panel>
    </div>
  );
}

export function DenialsPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(O.getDenials, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const { dir, name } = useNames();
  const [user, setUser] = useState("");
  const [type, setType] = useState("unit");
  const [scope, setScope] = useState("");
  const [perm, setPerm] = useState("view");
  const [why, setWhy] = useState("");
  const [until, setUntil] = useState("");
  const rows = rowsOf(list.data, "items");
  const problem = !user
    ? "Choose the person."
    : !scope
      ? "Choose what to block."
      : why.trim().length < 10
        ? "Give a reason (at least 10 letters)."
        : until && until < todayStr()
          ? "The end date cannot be in the past."
          : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        A block beats every grant. Use it to keep one person out of one thing (a conflict of
        interest, an investigation) without touching their other access.
      </Banner>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Section title="Active blocks">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nobody is blocked from anything.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {name(str(r.userId))} · {str(r.permission)} on {str(r.scopeType)}
                      </span>
                      <TwoStep
                        label="Lift the block"
                        sure="Yes, lift it"
                        onYes={() =>
                          void act.run(
                            O.deleteDenials(str(r.id)),
                            "DELETE",
                            undefined,
                            "Block lifted.",
                          )
                        }
                      />
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(r.reason)}
                      {str(r.expiresAt) && ` · until ${dayOnly(str(r.expiresAt))}`}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Block someone"
        submit="Block them"
        danger
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              O.postDenials,
              "POST",
              {
                userId: user,
                scopeType: type,
                scopeId: scope,
                permission: perm,
                reason: why.trim(),
                expiresAt: until ? futureIso(until) : null,
              },
              "Block created.",
            )
          ) {
            setWhy("");
            setScope("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Blocking is off because: {problem}</p>}
        <PersonPicker
          labelText="Person to block"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
        />
        <Select
          label="Block them from"
          value={type}
          onChange={(v) => {
            setType(v);
            setScope("");
          }}
          options={SCOPE}
        />
        <ScopePick type={type} value={scope} onChange={setScope} />
        <Select label="What they may not do" value={perm} onChange={setPerm} options={PERM} />
        <Field label="Reason" value={why} onChange={setWhy} area rows={3} max={500} />
        <Field
          label="Until (leave empty for no end)"
          type="date"
          value={until}
          onChange={setUntil}
        />
      </FormCard>
    </div>
  );
}

export function DelegationsPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(O.getDelegations, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const { dir, name } = useNames();
  const me = useGet<Rec>("/auth/me");
  const meId = str(me.data?.id);
  const [grant, setGrant] = useState("");
  const [to, setTo] = useState("");
  const [until, setUntil] = useState("");
  const [why, setWhy] = useState("");
  const rows = rowsOf(list.data, "items");
  const problem = !grant
    ? "Choose the grant to lend."
    : !to
      ? "Choose who borrows it."
      : to === meId
        ? "You cannot lend to yourself."
        : !until || until <= todayStr()
          ? "Choose an end date after today."
          : why.trim().length < 5
            ? "Give a reason."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        Lend one of your grants to a colleague while you are away. They get exactly that access, and
        only until the date you choose. You stay responsible.
      </Banner>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Section title="Delegations">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nothing is lent out.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {name(str(r.fromUserId))} → {name(str(r.toUserId))} · until{" "}
                      {stamp(str(r.endsAt))}
                    </span>
                    <TwoStep
                      label="End it now"
                      sure="Yes, end it"
                      onYes={() =>
                        void act.run(
                          O.deleteDelegations(str(r.id)),
                          "DELETE",
                          undefined,
                          "Delegation ended.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Lend a grant"
        submit="Lend it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              O.postDelegations,
              "POST",
              { grantId: grant, toUserId: to, endsAt: futureIso(until), reason: why.trim() },
              "Grant lent.",
            )
          )
            setWhy("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Lending is off because: {problem}</p>}
        <GrantChoice
          userId={meId}
          value={grant}
          onChange={setGrant}
          label="Which of your grants?"
        />
        <PersonPicker
          labelText="Lend it to"
          value={to}
          onChange={setTo}
          people={dir.people}
          ok={dir.ok}
        />
        <Field label="Until" type="date" value={until} onChange={setUntil} />
        <Field label="Reason" value={why} onChange={setWhy} max={500} />
      </FormCard>
    </div>
  );
}

export function ExpiringPanel() {
  const [days, setDays] = useState("30");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${O.getExpiring}?days=${days}`, [days, n]);
  const act = useAction(() => setN((x) => x + 1));
  const { name } = useNames();
  const [open, setOpen] = useState("");
  const [date, setDate] = useState("");
  const [why, setWhy] = useState("");
  const rows = rowsOf(list.data, "items");
  return (
    <div className="space-y-4">
      <Segmented
        name="exp-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "7", label: "7 days" },
          { id: "14", label: "14 days" },
          { id: "30", label: "30 days" },
          { id: "90", label: "90 days" },
        ]}
      />
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No grants end in the next {days} days.</Empty>
          ) : (
            <div className="space-y-3">
              <Tally
                items={[
                  { k: "Ending soon", v: rows.length },
                  {
                    k: "Within 7 days",
                    v: rows.filter((r) => num(r.daysLeft) <= 7).length,
                    tone: "warn",
                  },
                ]}
              />
              <TwoStep
                label="Remind everyone affected"
                sure="Yes, send reminders"
                onYes={() => void act.run(O.postExpiringRemind, "POST", {}, "Reminders sent.")}
              />
              <ul className="space-y-2">
                {rows.map((r) => {
                  const id = str(r.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {name(str(r.userId))} · {str(r.permission)} on {str(r.scopeType)}
                        </span>
                        <span
                          className={
                            num(r.daysLeft) <= 7 ? "font-medium text-gold-dark" : "text-xs"
                          }
                        >
                          {num(r.daysLeft)} day{num(r.daysLeft) === 1 ? "" : "s"} left
                        </span>
                      </div>
                      <Go quiet onClick={() => setOpen(open === id ? "" : id)}>
                        {open === id ? "Cancel" : "Renew"}
                      </Go>
                      {open === id && (
                        <div className="mt-2 space-y-2">
                          <Field label="New end date" type="date" value={date} onChange={setDate} />
                          <Field label="Why renew it?" value={why} onChange={setWhy} max={300} />
                          <Go
                            busy={act.busy}
                            disabled={!date || date <= todayStr() || why.trim().length < 5}
                            onClick={async () => {
                              if (
                                await act.run(
                                  O.postGrantsRenew(id),
                                  "POST",
                                  { expiresAt: futureIso(date), reason: why.trim() },
                                  "Grant renewed.",
                                )
                              ) {
                                setOpen("");
                                setWhy("");
                              }
                            }}
                          >
                            Renew the grant
                          </Go>
                          {(!date || date <= todayStr() || why.trim().length < 5) && (
                            <p className="text-xs text-ink/60">
                              Renewing is off until there is a future date and a reason.
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

const KIND = [
  { id: "extend", label: "Extend the end date" },
  { id: "upgrade", label: "Give more access" },
  { id: "downgrade", label: "Give less access" },
  { id: "revoke", label: "Take the grant away" },
];
export function ChangeApprovalsPanel() {
  const [status, setStatus] = useState("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${O.getChanges}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const { dir, name } = useNames();
  const [user, setUser] = useState("");
  const [grant, setGrant] = useState("");
  const [kind, setKind] = useState("extend");
  const [perm, setPerm] = useState("manage");
  const [until, setUntil] = useState("");
  const [why, setWhy] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = rowsOf(list.data, "items");
  const problem = !grant
    ? "Choose the grant."
    : why.trim().length < 10
      ? "Give a reason (at least 10 letters)."
      : kind === "extend" && (!until || until <= todayStr())
        ? "Choose a future end date."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        A change to a grant needs two people: one asks, a different one decides. You cannot approve
        your own request.
      </Banner>
      <Segmented
        name="chg-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "pending", label: "Waiting" },
          { id: "approved", label: "Approved" },
          { id: "refused", label: "Refused" },
        ]}
      />
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No requests in this list.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {KIND.find((k) => k.id === str(r.kind))?.label ?? str(r.kind)}
                      </span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(r.reason)}
                      {str(r.newPermission) && ` · new level: ${str(r.newPermission)}`}
                      {r.requestedById ? ` · asked by ${name(str(r.requestedById))}` : ""}
                    </p>
                    {str(r.status) === "pending" && (
                      <div className="mt-2 space-y-2">
                        <Field
                          label="Note (needed to refuse)"
                          value={note[id] ?? ""}
                          onChange={(v) => setNote({ ...note, [id]: v })}
                          max={500}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Go
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                O.postChangesDecide(id),
                                "POST",
                                { approve: true, note: (note[id] ?? "").trim() || null },
                                "Approved and applied.",
                              )
                            }
                          >
                            Approve
                          </Go>
                          <TwoStep
                            label="Refuse"
                            sure="Yes, refuse"
                            danger
                            disabled={(note[id] ?? "").trim().length < 3}
                            onYes={() =>
                              void act.run(
                                O.postChangesDecide(id),
                                "POST",
                                { approve: false, note: (note[id] ?? "").trim() },
                                "Refused.",
                              )
                            }
                          />
                        </div>
                        {(note[id] ?? "").trim().length < 3 && (
                          <p className="text-xs text-ink/60">
                            Refusing is off until you write why.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Ask for a change"
        submit="Send the request"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              O.postChanges,
              "POST",
              {
                grantId: grant,
                kind,
                newPermission: kind === "upgrade" || kind === "downgrade" ? perm : null,
                newExpiresAt: kind === "extend" ? futureIso(until) : null,
                reason: why.trim(),
              },
              "Request sent for a decision.",
            )
          )
            setWhy("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <PersonPicker
          labelText="Whose grant"
          value={user}
          onChange={(v) => {
            setUser(v);
            setGrant("");
          }}
          people={dir.people}
          ok={dir.ok}
        />
        <GrantChoice userId={user} value={grant} onChange={setGrant} />
        <Select label="What should change" value={kind} onChange={setKind} options={KIND} />
        {(kind === "upgrade" || kind === "downgrade") && (
          <Select label="New level" value={perm} onChange={setPerm} options={PERM} />
        )}
        {kind === "extend" && (
          <Field label="New end date" type="date" value={until} onChange={setUntil} />
        )}
        <Field label="Reason" value={why} onChange={setWhy} area rows={3} max={500} />
      </FormCard>
    </div>
  );
}

export function EmergencyPanel() {
  const [review, setReview] = useState(false);
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${O.getEmergency}${review ? "?needsReview=1" : ""}`, [review, n]);
  const act = useAction(() => setN((x) => x + 1));
  const { dir, name } = useNames();
  const [user, setUser] = useState("");
  const [type, setType] = useState("unit");
  const [scope, setScope] = useState("");
  const [perm, setPerm] = useState("view");
  const [why, setWhy] = useState("");
  const [hours, setHours] = useState("2");
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = rowsOf(list.data, "items");
  const problem = !user
    ? "Choose the person."
    : !scope
      ? "Choose what it is for."
      : why.trim().length < 20
        ? "Explain the emergency (at least 20 letters)."
        : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Break-glass access">
        It starts at once, lasts only a few hours, and is flagged for a later review by someone
        else. Use it only when waiting for normal approval would cause harm.
      </Banner>
      <label className="flex min-h-[44px] items-center gap-2 text-sm">
        <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} />{" "}
        Only those still waiting for a review
      </label>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No emergency access on record.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {name(str(r.userId))} · {str(r.permission)} on {str(r.scopeType)}
                      </span>
                      <span className="flex gap-1">
                        {bool(r.live) && <StatusPill status="live" />}
                        {bool(r.needsReview) && <StatusPill status="needs review" />}
                      </span>
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(r.justification)} · ends {stamp(str(r.expiresAt))}
                    </p>
                    <div className="mt-2 space-y-2">
                      {bool(r.live) && (
                        <TwoStep
                          label="End it now"
                          sure="Yes, end it"
                          danger
                          onYes={() =>
                            void act.run(
                              O.postEmergencyClose(id),
                              "POST",
                              {},
                              "Emergency access ended.",
                            )
                          }
                        />
                      )}
                      {bool(r.needsReview) && (
                        <>
                          <Field
                            label="Your review: was it justified?"
                            value={note[id] ?? ""}
                            onChange={(v) => setNote({ ...note, [id]: v })}
                            max={500}
                          />
                          <Go
                            busy={act.busy}
                            disabled={(note[id] ?? "").trim().length < 10}
                            onClick={() =>
                              void act.run(
                                O.postEmergencyReview(id),
                                "POST",
                                { note: (note[id] ?? "").trim() },
                                "Review recorded.",
                              )
                            }
                          >
                            Record the review
                          </Go>
                          {(note[id] ?? "").trim().length < 10 && (
                            <p className="text-xs text-ink/60">
                              Recording is off until your review has at least 10 letters.
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Give emergency access"
        submit="Grant it now"
        danger
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              O.postEmergency,
              "POST",
              {
                userId: user,
                scopeType: type,
                scopeId: scope,
                permission: perm,
                justification: why.trim(),
                expiresAt: inDays(Number(hours) / 24),
              },
              "Emergency access granted. It will need a review.",
            )
          )
            setWhy("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Granting is off because: {problem}</p>}
        <PersonPicker
          labelText="Who needs it"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
        />
        <Select
          label="For"
          value={type}
          onChange={(v) => {
            setType(v);
            setScope("");
          }}
          options={SCOPE}
        />
        <ScopePick type={type} value={scope} onChange={setScope} />
        <Select label="Level" value={perm} onChange={setPerm} options={PERM} />
        <Select
          label="For how long"
          value={hours}
          onChange={setHours}
          options={[
            { id: "1", label: "1 hour" },
            { id: "2", label: "2 hours" },
            { id: "4", label: "4 hours" },
            { id: "8", label: "8 hours" },
          ]}
        />
        <Field
          label="Why is this an emergency?"
          value={why}
          onChange={setWhy}
          area
          rows={3}
          max={1000}
        />
      </FormCard>
    </div>
  );
}

export function ExplainPanel() {
  const { dir } = useNames();
  const [user, setUser] = useState("");
  const [type, setType] = useState("unit");
  const [scope, setScope] = useState("");
  const [perm, setPerm] = useState("view");
  const [asked, setAsked] = useState("");
  const q = useGet<Rec>(asked || null, [asked]);
  const via = rec(q.data?.via);
  return (
    <div className="space-y-4">
      <Banner>
        Find out why someone can, or cannot, do something. It follows grants, passing-down, blocks
        and lending.
      </Banner>
      <Panel title="Ask">
        <PersonPicker
          labelText="Person"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
        />
        <Select
          label="About"
          value={type}
          onChange={(v) => {
            setType(v);
            setScope("");
          }}
          options={SCOPE}
        />
        <ScopePick type={type} value={scope} onChange={setScope} />
        <Select label="Can they" value={perm} onChange={setPerm} options={PERM} />
        <Go
          disabled={!user || !scope}
          onClick={() =>
            setAsked(
              `${O.getExplain}?userId=${encodeURIComponent(user)}&type=${type}&id=${encodeURIComponent(scope)}&need=${perm}`,
            )
          }
        >
          Explain
        </Go>
        {(!user || !scope) && (
          <p className="text-xs text-ink/60">
            Explain is off until a person and an item are chosen.
          </p>
        )}
      </Panel>
      {asked && (
        <Loaded q={q}>
          {() => (
            <div
              role="status"
              className={`rounded border p-3 text-sm ${bool(q.data?.allowed) ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}
            >
              <p className="font-medium">
                {bool(q.data?.allowed) ? "Yes, they can." : "No, they cannot."}
              </p>
              <p>{str(q.data?.reason)}</p>
              {str(via.scopeType) && (
                <p className="text-xs">
                  Through a {str(via.permission)} grant on a {str(via.scopeType)}
                  {bool(via.inherited) ? ", passed down" : ""}.
                </p>
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}
