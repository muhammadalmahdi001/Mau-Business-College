// A65 SEC — Security and privacy: protected ID numbers, how long audit logs are kept (and the guarded purge), periodic reviews of who can see data and who has privileged access,
// and checking a service-account token.
// Real routes (under /registry-sec37): POST /fields, POST /fields/reveal, GET /fields/:id/masked, POST /fields/exists, POST /fields/migrate-staff, GET|POST /audit-retention, POST /audit-retention/purge,
// POST /reviews/data/open, GET /reviews/data, POST /reviews/privileged/open, GET /reviews/privileged, POST /reviews/items/:id/decide, POST /reviews/:id/sign-off, POST /service-accounts/verify.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp, dateIso } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { NumBox, Section, useResult, whole } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { Facts } from "../ux65/UxPanels";
import { S } from "./secRoutes";

const KINDS: Record<string, string> = {
  nationalId: "National ID number",
  passport: "Passport number",
  kraPin: "KRA PIN",
  bankAccount: "Bank account",
  guardianId: "Guardian ID number",
};

export function ProtectedFieldsPanel({ canReveal }: { canReveal: boolean }) {
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [n, setN] = useState(0);
  const masked = useGet<Rec>(stu ? `${S.getFieldsMasked(stu.id)}?entityType=Student` : null, [
    stu?.id,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [kind, setKind] = useState("nationalId");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [shown, setShown] = useState("");
  const rev = useResult<Rec>();
  const look = useResult<Rec>();
  const [kindL, setKindL] = useState("nationalId");
  const [valueL, setValueL] = useState("");
  const mig = useResult<Rec>();
  const bad =
    value.trim().length < 4 || value.trim().length > 40
      ? "Enter the number (4 to 40 characters)."
      : "";
  const stored = Object.entries(rec(masked.data?.fields ?? masked.data)).filter(
    ([, v]) => typeof v === "string",
  );
  return (
    <div className="space-y-4">
      <Banner>
        ID numbers are stored scrambled. People see only a masked version, and every time someone
        reveals the full number, their reason is recorded.
      </Banner>
      <StudentFinder
        label="Learner"
        value={stu}
        onChange={(s) => {
          setStu(s);
          setShown("");
        }}
      />
      {stu && (
        <>
          <Section title="Numbers held for this learner">
            <Loaded q={masked}>
              {() =>
                stored.length === 0 ? (
                  <Empty>No protected numbers are stored.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {stored.map(([k, v]) => (
                      <li
                        key={k}
                        className="flex justify-between rounded border border-line bg-white p-2"
                      >
                        <span>{KINDS[k] ?? k}</span>
                        <code>{String(v)}</code>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Store or replace a number"
            submit="Store it"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!bad}
            onSubmit={async () => {
              if (
                await act.run(
                  S.postFields,
                  "POST",
                  { entityType: "Student", entityId: stu.id, kind, value: value.trim() },
                  "Stored. Only the masked version will show.",
                )
              )
                setValue("");
            }}
          >
            {bad && <p className="text-xs text-ink/60">Storing is off because: {bad}</p>}
            <Select
              label="Kind"
              value={kind}
              onChange={setKind}
              options={Object.entries(KINDS).map(([id, label]) => ({ id, label }))}
            />
            <Field label="Number" value={value} onChange={setValue} max={40} />
          </FormCard>
          {canReveal && (
            <Panel
              title="Reveal the full number"
              note="Allowed for the super administrator, HR and the registrar. The reason is kept in the audit log."
            >
              <Select
                label="Kind"
                value={kind}
                onChange={setKind}
                options={Object.entries(KINDS).map(([id, label]) => ({ id, label }))}
              />
              <Field
                label="Why do you need to see it?"
                value={reason}
                onChange={setReason}
                max={200}
              />
              <Go
                busy={rev.busy}
                disabled={reason.trim().length < 8}
                onClick={() =>
                  void rev
                    .run(S.postFieldsReveal, "POST", {
                      entityType: "Student",
                      entityId: stu.id,
                      kind,
                      reason: reason.trim(),
                    })
                    .then((r) => r && setShown(str(r.value ?? r.plain)))
                }
              >
                Reveal
              </Go>
              {reason.trim().length < 8 && (
                <p className="text-xs text-ink/60">
                  Revealing is off until the reason has at least 8 letters.
                </p>
              )}
              {rev.err && <Banner tone="danger">{rev.err}</Banner>}
              {shown && (
                <div className="flex items-center gap-2">
                  <code className="rounded bg-sand p-2">{shown}</code>
                  <Go quiet onClick={() => setShown("")}>
                    Hide
                  </Go>
                </div>
              )}
            </Panel>
          )}
        </>
      )}
      <Panel title="Is this number already registered?" note="Checks without showing whose it is.">
        <div className="grid items-end gap-3 sm:grid-cols-[14rem_1fr_auto]">
          <Select
            label="Kind"
            value={kindL}
            onChange={setKindL}
            options={Object.entries(KINDS).map(([id, label]) => ({ id, label }))}
          />
          <Field label="Number" value={valueL} onChange={setValueL} max={40} />
          <Go
            busy={look.busy}
            disabled={valueL.trim().length < 4}
            onClick={() =>
              void look.run(S.postFieldsExists, "POST", { kind: kindL, value: valueL.trim() })
            }
          >
            Check
          </Go>
        </div>
        {look.err && <Banner tone="warn">{look.err}</Banner>}
        {look.data && (
          <Banner tone={bool(look.data.registered) ? "warn" : "ok"}>
            {bool(look.data.registered)
              ? "Yes, it is already registered to someone."
              : "No, it is not registered."}
          </Banner>
        )}
      </Panel>
      {canReveal && (
        <Panel
          title="Protect existing staff ID numbers"
          note="Moves staff national ID numbers still stored in plain text into the protected store, 200 at a time. Run it again until it reports none left."
        >
          <TwoStep
            label="Protect the next batch"
            sure="Yes, run it"
            onYes={() => void mig.run(S.postFieldsMigrateStaff, "POST", {})}
          />
          {mig.err && <Banner tone="warn">{mig.err}</Banner>}
          {mig.data && <Facts d={mig.data} />}
        </Panel>
      )}
    </div>
  );
}

export function AuditRetentionPanel({ canPurge }: { canPurge: boolean }) {
  const [n, setN] = useState(0);
  const st = useGet<Rec>(S.getAuditRetention, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [days, setDays] = useState("");
  const [word, setWord] = useState("");
  const d = whole(days);
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Audit logs are evidence">
        They are kept for at least 7 years and can be set up to 20. Only entries already covered by
        a verified seal can ever be purged, and never while a legal hold is active.
      </Banner>
      <Loaded q={st}>
        {(s) => (
          <>
            <Tally
              items={[
                { k: "Kept for", v: `${num(s.retentionYears)} years` },
                { k: "Entries", v: num(s.total) },
                { k: "Oldest", v: s.oldest ? stamp(str(s.oldest)) : "—" },
                {
                  k: "Past retention",
                  v: num(s.olderThanRetention),
                  tone: num(s.olderThanRetention) ? "warn" : "ok",
                },
                { k: "Can be purged", v: num(s.eligibleForPurge) },
                {
                  k: "Legal holds",
                  v: num(s.legalHolds ?? s.holds),
                  tone: num(s.legalHolds ?? s.holds) ? "warn" : "neutral",
                },
              ]}
            />
            <FormCard
              title="Change how long they are kept"
              submit="Save"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={d === null || d < 2555 || d > 7300}
              onSubmit={() =>
                act.run(S.postAuditRetention, "POST", { days: d }, "Retention saved.")
              }
            >
              <NumBox
                label="Keep for"
                value={days}
                onChange={setDays}
                min={2555}
                max={7300}
                suffix="days"
                hint="At least 2555 (7 years); at most 7300 (20 years)."
              />
              {(d === null || d < 2555 || d > 7300) && (
                <p className="text-xs text-ink/60">
                  Saving is off until the number is between 2555 and 7300.
                </p>
              )}
            </FormCard>
            {canPurge && (
              <Panel title="Purge old entries">
                <p className="text-sm">
                  {num(s.eligibleForPurge)} entries are old enough, sealed, and not under a hold.
                  This cannot be undone.
                </p>
                <Field label={"Type PURGE AUDIT LOGS to confirm"} value={word} onChange={setWord} />
                <TwoStep
                  label="Purge now"
                  sure="Yes, purge them"
                  danger
                  disabled={word !== "PURGE AUDIT LOGS" || num(s.eligibleForPurge) === 0}
                  onYes={() =>
                    void act.run(S.postAuditRetentionPurge, "POST", { confirm: word }, "Purged.")
                  }
                />
                {(word !== "PURGE AUDIT LOGS" || num(s.eligibleForPurge) === 0) && (
                  <p className="text-xs text-ink/60">
                    Purging is off until the confirmation words are typed exactly and something is
                    eligible.
                  </p>
                )}
              </Panel>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function ReviewBoard({ kind, canOpen }: { kind: "data" | "privileged"; canOpen: boolean }) {
  const [n, setN] = useState(0);
  const board = useGet<Rec>(kind === "data" ? S.getReviewsData : S.getReviewsPrivileged, [n, kind]);
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const items = asArr<Rec>(board.data?.items ?? board.data?.rows);
  const camp = rec(board.data?.campaign);
  const label = kind === "data" ? "data access" : "privileged access";
  return (
    <div className="space-y-4">
      <Banner>
        {kind === "data"
          ? "Each owner of a dataset confirms that the people who can see it still need to."
          : "Each person with an administrator-level role is confirmed, reduced or removed by someone who is not them."}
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
      <Loaded q={board}>
        {() =>
          items.length === 0 && !str(camp.id) ? (
            <Empty>No {label} review is open.</Empty>
          ) : (
            <div className="space-y-3">
              {str(camp.id) && (
                <Tally
                  items={[
                    { k: "Review", v: str(camp.title) },
                    { k: "Due", v: stamp(str(camp.dueAt)) },
                    { k: "Status", v: <StatusPill status={str(camp.status)} /> },
                  ]}
                />
              )}
              <ul className="space-y-2">
                {items.map((it) => {
                  const id = str(it.id);
                  const done = str(it.decision);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {str(it.subject ?? it.label ?? it.email ?? it.role)}
                        </span>
                        {done ? (
                          <StatusPill status={done} />
                        ) : (
                          <StatusPill status="awaiting decision" />
                        )}
                      </div>
                      <p className="text-xs text-ink/65">
                        {clip(str(it.detail ?? it.description ?? it.scope), 160)}
                      </p>
                      {!done && (
                        <div className="mt-2 space-y-2">
                          <Field
                            label="Note (needed to reduce or remove)"
                            value={note[id] ?? ""}
                            onChange={(v) => setNote({ ...note, [id]: v })}
                            max={300}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Go
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  S.postReviewsItemsDecide(id),
                                  "POST",
                                  { decision: "keep", note: (note[id] ?? "").trim() },
                                  "Kept.",
                                )
                              }
                            >
                              Keep as it is
                            </Go>
                            <Go
                              quiet
                              busy={act.busy}
                              disabled={(note[id] ?? "").trim().length < 5}
                              onClick={() =>
                                void act.run(
                                  S.postReviewsItemsDecide(id),
                                  "POST",
                                  { decision: "reduce", note: (note[id] ?? "").trim() },
                                  "Marked to reduce.",
                                )
                              }
                            >
                              Reduce
                            </Go>
                            <TwoStep
                              label="Remove access"
                              sure="Yes, remove"
                              danger
                              disabled={(note[id] ?? "").trim().length < 5}
                              onYes={() =>
                                void act.run(
                                  S.postReviewsItemsDecide(id),
                                  "POST",
                                  { decision: "remove", note: (note[id] ?? "").trim() },
                                  "Marked to remove.",
                                )
                              }
                            />
                          </div>
                          {(note[id] ?? "").trim().length < 5 && (
                            <p className="text-xs text-ink/60">
                              Reduce and remove are off until you write a short note.
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {str(camp.id) &&
                items.length > 0 &&
                items.every((i) => str(i.decision)) &&
                !str(camp.signedOffAt) && (
                  <TwoStep
                    label="Sign off the review"
                    sure="Yes, sign off"
                    onYes={() =>
                      void act.run(
                        S.postReviewsSignOff(str(camp.id)),
                        "POST",
                        {},
                        "Review signed off.",
                      )
                    }
                  />
                )}
            </div>
          )
        }
      </Loaded>
      {canOpen && (
        <FormCard
          title={`Open a ${label} review`}
          submit="Open it"
          busy={act.busy}
          disabled={title.trim().length < 5 || !due}
          onSubmit={async () => {
            if (
              await act.run(
                kind === "data" ? S.postReviewsDataOpen : S.postReviewsPrivilegedOpen,
                "POST",
                { title: title.trim(), dueAt: dateIso(due) },
                "Review opened.",
              )
            )
              setTitle("");
          }}
        >
          <Field label="Title" value={title} onChange={setTitle} max={200} />
          <Field label="Finish by" type="date" value={due} onChange={setDue} />
          {(title.trim().length < 5 || !due) && (
            <p className="text-xs text-ink/60">
              Opening is off until there is a title (5+ letters) and a date.
            </p>
          )}
        </FormCard>
      )}
    </div>
  );
}
export function AccessReviewsPanel({ canOpen }: { canOpen: boolean }) {
  const [kind, setKind] = useState<"data" | "privileged">("data");
  return (
    <div className="space-y-4">
      <Segmented
        name="sec-review"
        value={kind}
        onChange={setKind}
        options={[
          { id: "data", label: "Who can see data" },
          { id: "privileged", label: "Privileged access" },
        ]}
      />
      <ReviewBoard key={kind} kind={kind} canOpen={canOpen} />
    </div>
  );
}

export function ServiceTokenPanel() {
  const out = useResult<Rec>();
  const [token, setToken] = useState("");
  const [scope, setScope] = useState("");
  return (
    <div className="space-y-4">
      <Banner>
        Checks whether a service-account token is genuine and allowed to use a scope. This is what a
        connected system does before it is let in. Too many tries in a minute are refused.
      </Banner>
      <FormCard
        title="Check a token"
        submit="Check it"
        busy={out.busy}
        err={out.err}
        disabled={token.trim().length < 20 || !scope.trim()}
        onSubmit={() =>
          out.run(S.postServiceAccountsVerify, "POST", { token: token.trim(), scope: scope.trim() })
        }
      >
        <Field label="Token" value={token} onChange={setToken} max={120} type="password" />
        <Field
          label="Scope it wants to use"
          value={scope}
          onChange={setScope}
          max={40}
          placeholder="e.g. students:read"
        />
        {(token.trim().length < 20 || !scope.trim()) && (
          <p className="text-xs text-ink/60">
            Checking is off until the token (20+ characters) and a scope are filled.
          </p>
        )}
        {out.data && (
          <Banner
            tone={bool(out.data.ok ?? out.data.valid ?? true) ? "ok" : "danger"}
            title="Result"
          >
            <Facts d={out.data} />
          </Banner>
        )}
      </FormCard>
    </div>
  );
}
