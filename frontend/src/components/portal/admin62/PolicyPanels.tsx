// A62 ADM — the rules the institution runs on: grading policy, AI budgets, the privacy policy and approval of configuration changes.
// Real routes (under /registry-adm39): GET|POST /grading-policy, POST /grading-policy/reset, POST /grading-policy/preview, GET|POST /ai-budgets, POST /ai-budgets/remove, POST /ai-budgets/check,
// GET|POST /privacy-policy, GET /privacy-policy/versions, POST /privacy-policy/:id/publish, GET /privacy-policy/diff, GET /privacy-policy/must-accept,
// GET|POST /config-changes, POST /config-changes/:id/decide, POST /config-changes/:id/withdraw.
import { useEffect, useState } from "react";
import { Loaded, day, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import {
  Banner,
  DateTimeField,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, iso, plain } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";

const B = "/registry-adm39";

/* ---------- grading ---------- */

function GradeEditor({ p, onDone }: { p: Rec; onDone: () => void }) {
  const isBool = typeof p.value === "boolean";
  const [v, setV] = useState(isBool ? String(p.value) : str(p.value));
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  const n = real(v);
  const value: number | boolean | null = isBool ? v === "true" : n;
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2">
      {isBool ? (
        <Check label="On" checked={v === "true"} onChange={(x) => setV(String(x))} />
      ) : (
        <NumBox label="New value" value={v} onChange={setV} step={0.1} />
      )}
      <Field label="Why change it (optional)" value={note} onChange={setNote} max={200} />
      <div className="flex flex-wrap items-center gap-3">
        <Go
          busy={act.busy}
          disabled={value === null || value === p.value}
          onClick={() =>
            void act.run(
              `${B}/grading-policy`,
              "POST",
              { key: str(p.key), value, ...(note.trim() ? { note: note.trim() } : {}) },
              "Policy changed.",
            )
          }
        >
          Save
        </Go>
        <TwoStep
          label="Go back to the default"
          sure="Yes, reset"
          onYes={() =>
            void act.run(`${B}/grading-policy/reset`, "POST", { key: str(p.key) }, "Policy reset.")
          }
        />
        {act.msg && (
          <span role="status" className="text-xs text-forest">
            {act.msg}
          </span>
        )}
        {act.err && (
          <span role="alert" className="text-xs text-red-700">
            {act.err}
          </span>
        )}
      </div>
    </div>
  );
}

function GradePreview() {
  const [scores, setScores] = useState("45, 52, 61, 70, 88");
  const [pass, setPass] = useState("50");
  const [pen, setPen] = useState("0");
  const [late, setLate] = useState("0");
  const r = useResult<unknown>();
  const list = scores
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);
  const bad = !list.length || list.some((x) => !Number.isFinite(x)) || real(pass) === null;
  const d = rec(r.data);
  return (
    <FormCard
      title="Try a policy on sample marks"
      note="See what a pass mark and late penalty would do before you change them."
      submit="Show the effect"
      busy={r.busy}
      err={r.err}
      disabled={bad}
      onSubmit={() =>
        void r.run(`${B}/grading-policy/preview`, "POST", {
          scores: list,
          passMark: real(pass),
          latePenaltyPct: real(pen) ?? 0,
          lateCount: whole(late) ?? 0,
        })
      }
    >
      <Field
        label="Sample marks"
        value={scores}
        onChange={setScores}
        hint="Separate with commas."
      />
      <div className="flex flex-wrap gap-3">
        <NumBox label="Pass mark" value={pass} onChange={setPass} />
        <NumBox label="Late penalty" value={pen} onChange={setPen} suffix="%" />
        <NumBox label="Of the marks, how many were late" value={late} onChange={setLate} min={0} />
      </div>
      {r.data !== null && <ResultView data={d} caption="Effect" />}
    </FormCard>
  );
}

export function GradingPanel() {
  const q = useGet<unknown>(`${B}/grading-policy`);
  const [open, setOpen] = useState("");
  const d = rec(q.data);
  const pol = asArr<Rec>(d.policies);
  return (
    <div className="space-y-4">
      <Section
        title="Grading policies"
        note="Settings that change how marks become grades across the college. Each change is recorded."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={pol}
              empty="No grading policies are defined."
              title={(r) => words(str(r.key))}
              status={(r) =>
                r.isDefault === true || r.overridden === false ? "default" : "changed"
              }
              meta={(r) => [
                { k: "Now", v: plain(r.value) },
                { k: "Default", v: plain(r.default) },
                { k: "Note", v: str(r.note ?? r.description) },
              ]}
              body={(r) => (open === str(r.key) ? <GradeEditor p={r} onDone={q.reload} /> : null)}
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.key)}
                  onClick={() => setOpen(open === str(r.key) ? "" : str(r.key))}
                >
                  {open === str(r.key) ? "Close" : "Change"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
      <GradePreview />
      <Section title="Competency scales">
        <Loaded q={q}>
          {() => (
            <AutoTable
              rows={asArr<Rec>(d.scales)}
              caption="Scales"
              only={["code", "name", "isDefault", "active"]}
              empty="No scales."
            />
          )}
        </Loaded>
      </Section>
      <Section title="Recent policy changes">
        <Loaded q={q}>
          {() => (
            <AutoTable
              rows={asArr<Rec>(d.recentChanges).map((c) => ({
                ...c,
                when: when(str(c.createdAt)),
              }))}
              caption="Changes"
              only={["key", "value", "when", "note"]}
              empty="Nothing has been changed yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- AI budgets ---------- */

export function AiBudgetPanel() {
  const q = useGet<unknown>(`${B}/ai-budgets`);
  const [scope, setScope] = useState("");
  const [req, setReq] = useState("");
  const [chars, setChars] = useState("");
  const [alert, setAlert] = useState("80");
  const [on, setOn] = useState(true);
  const [feature, setFeature] = useState("");
  const act = useAction(q.reload);
  const check = useResult<unknown>();
  const rows = asArr<Rec>(q.data);
  const r = whole(req),
    c = chars.trim() === "" ? undefined : whole(chars),
    a = whole(alert);
  const problem =
    scope.trim().length < 2
      ? "Name what the budget covers (for example tutor or all)."
      : r === null || r < 0
        ? "Enter the monthly request limit."
        : c === null
          ? "Characters must be a whole number."
          : a === null || a < 1 || a > 100
            ? "The alert level is 1 to 100 percent."
            : "";
  const cd = rec(check.data);
  return (
    <div className="space-y-4">
      <Section
        title="AI use this month"
        note="Each budget caps how many AI requests a feature can make in a month. Learners see a calm message when it runs out."
      >
        <Loaded q={q}>
          {() =>
            rows.length ? (
              <ul className="space-y-3">
                {rows.map((b) => {
                  const used = num(b.usedRequests ?? b.used ?? rec(b.used).requests),
                    cap = num(b.monthlyRequests);
                  const pct = cap ? Math.round((used / cap) * 100) : 0;
                  return (
                    <li key={str(b.scope)} className="border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{words(str(b.scope))}</span>
                        <span className="text-xs text-ink/60">
                          {b.enabled === false ? "switched off" : `${used} of ${cap} requests`}
                        </span>
                      </div>
                      <Meter
                        label={`${words(str(b.scope))}: ${pct}% of the monthly budget used`}
                        value={used}
                        max={Math.max(1, cap)}
                        tone={pct >= 100 ? "danger" : pct >= num(b.alertPct, 80) ? "warn" : "ok"}
                      />
                      <div className="mt-2 flex flex-wrap gap-3">
                        <button
                          type="button"
                          className="min-h-[44px] text-sm text-navy underline"
                          onClick={() => {
                            setScope(str(b.scope));
                            setReq(String(cap));
                            setChars(b.monthlyChars ? String(num(b.monthlyChars)) : "");
                            setAlert(String(num(b.alertPct, 80)));
                            setOn(b.enabled !== false);
                          }}
                        >
                          Edit
                        </button>
                        <TwoStep
                          label="Remove"
                          danger
                          sure="Yes, remove"
                          onYes={() =>
                            void act.run(
                              `${B}/ai-budgets/remove`,
                              "POST",
                              { scope: str(b.scope) },
                              "Budget removed.",
                            )
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">No budgets are set, so AI use is not capped.</p>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Set a budget"
        note="Saving a scope that already exists replaces it."
        submit="Save budget"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            `${B}/ai-budgets`,
            "POST",
            {
              scope: scope.trim(),
              monthlyRequests: r,
              ...(c !== undefined && c !== null ? { monthlyChars: c } : {}),
              alertPct: a,
              enabled: on,
            },
            "Budget saved.",
          )
        }
      >
        <Field
          label="Covers"
          value={scope}
          onChange={setScope}
          max={60}
          hint="A feature name, or “all”."
        />
        <div className="flex flex-wrap gap-3">
          <NumBox label="Requests per month" value={req} onChange={setReq} min={0} />
          <NumBox
            label="Characters per month (optional)"
            value={chars}
            onChange={setChars}
            min={0}
          />
          <NumBox
            label="Warn me at"
            value={alert}
            onChange={setAlert}
            min={1}
            max={100}
            suffix="%"
          />
        </div>
        <Check label="Budget is active" checked={on} onChange={setOn} />
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <FormCard
        title="Would this feature be allowed right now?"
        submit="Check"
        busy={check.busy}
        err={check.err}
        disabled={!feature.trim()}
        onSubmit={() =>
          void check.run(`${B}/ai-budgets/check`, "POST", { feature: feature.trim() })
        }
      >
        <Field label="Feature" value={feature} onChange={setFeature} max={60} />
        {check.data !== null && (
          <Banner
            tone={cd.allowed === false ? "danger" : "ok"}
            title={cd.allowed === false ? "Blocked: the budget is used up" : "Allowed"}
          >
            {str(cd.reason ?? cd.message)}
          </Banner>
        )}
      </FormCard>
    </div>
  );
}

/* ---------- privacy policy ---------- */

export function PrivacyPolicyPanel() {
  const cur = useGet<unknown>(`${B}/privacy-policy`);
  const [n, setN] = useState(0);
  const ver = useGet<unknown>(`${B}/privacy-policy/versions`, [n]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [mail, setMail] = useState("");
  const [from, setFrom] = useState("");
  const [again, setAgain] = useState(false);
  const [a, setA] = useState("");
  const [b2, setB2] = useState("");
  const [go, setGo] = useState("");
  const diff = useGet<unknown>(go || null, [go]);
  const act = useAction(() => {
    setN((x) => x + 1);
    cur.reload();
  });
  const rows = asArr<Rec>(ver.data);
  const opts = rows.map((v) => ({
    id: str(v.id),
    label: `Version ${num(v.version)} — ${str(v.title)} (${str(v.status)})`,
  }));
  const c = rec(cur.data);
  const bad =
    title.trim().length < 3
      ? "Give the policy a title."
      : body.trim().length < 50
        ? "The policy text is too short (at least 50 characters)."
        : !/^\S+@\S+\.\S+$/.test(mail)
          ? "Enter the contact e-mail address."
          : !from
            ? "Choose when it takes effect."
            : "";
  useEffect(() => {
    if (!title && c.title) {
      setTitle(str(c.title));
      setBody(str(c.body));
      setMail(str(c.contactEmail));
    }
  }, [cur.data]); // eslint-disable-line
  return (
    <div className="space-y-4">
      <Section title="The policy in force" note="What people see on the privacy page today.">
        <Loaded q={cur}>
          {() =>
            c.version ? (
              <div className="space-y-2 text-sm">
                <p className="font-medium">
                  {str(c.title)} <span className="text-ink/60">version {num(c.version)}</span>
                </p>
                <p className="text-xs text-ink/60">
                  Effective {day(str(c.effectiveFrom))} · contact {str(c.contactEmail)}
                  {c.requiresReaccept ? " · everyone must accept again" : ""}
                </p>
                <div className="max-h-64 overflow-auto whitespace-pre-wrap border border-line bg-white p-3">
                  {str(c.body)}
                </div>
              </div>
            ) : (
              <Banner tone="warn" title="No policy is published">
                Publish one below so people can read it.
              </Banner>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Write a new version"
        note="A new version is a draft until you publish it. Earlier versions are kept."
        submit="Save as draft"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!bad}
        onSubmit={() =>
          act.run(
            `${B}/privacy-policy`,
            "POST",
            {
              title: title.trim(),
              body,
              contactEmail: mail.trim(),
              effectiveFrom: iso(from),
              requiresReaccept: again,
            },
            "Draft saved.",
          )
        }
      >
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <Field label="Policy text" area rows={12} value={body} onChange={setBody} max={100000} />
        <Field
          label="Contact e-mail for privacy questions"
          type="email"
          value={mail}
          onChange={setMail}
          max={160}
        />
        <DateTimeField label="Takes effect on" value={from} onChange={setFrom} />
        <Check
          label="Everyone must accept this version again"
          checked={again}
          onChange={setAgain}
        />
        {bad && <p className="text-xs text-ink/60">{bad}</p>}
      </FormCard>
      <Section title="All versions">
        <Loaded q={ver}>
          {() => (
            <ItemList
              rows={rows}
              empty="No versions yet."
              title={(r) => `Version ${num(r.version)} — ${str(r.title)}`}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Effective", v: day(str(r.effectiveFrom)) },
                { k: "Published", v: r.publishedAt ? day(str(r.publishedAt)) : "" },
                { k: "Re-accept", v: r.requiresReaccept ? "Yes" : "" },
              ]}
              actions={(r) =>
                str(r.status) === "draft" ? (
                  <TwoStep
                    label="Publish"
                    sure="Yes, publish"
                    onYes={() =>
                      void act.run(
                        `${B}/privacy-policy/${str(r.id)}/publish`,
                        "POST",
                        undefined,
                        "Published.",
                      )
                    }
                  />
                ) : null
              }
            />
          )}
        </Loaded>
      </Section>
      <Section title="Compare two versions">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Older" value={a} onChange={setA} options={opts} none="Choose" />
          <Select label="Newer" value={b2} onChange={setB2} options={opts} none="Choose" />
        </div>
        <Go
          disabled={!a || !b2 || a === b2}
          onClick={() =>
            setGo(`${B}/privacy-policy/diff?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b2)}`)
          }
        >
          Compare
        </Go>
        {go && <Loaded q={diff}>{(d) => <ResultView data={d} caption="Differences" />}</Loaded>}
      </Section>
      <MustAccept />
    </div>
  );
}

function MustAccept() {
  const [v, setV] = useState("");
  const [go, setGo] = useState<number | null>(null);
  const q = useGet<unknown>(go === null ? null : `${B}/privacy-policy/must-accept?accepted=${go}`, [
    go,
  ]);
  const d = rec(q.data);
  return (
    <Section
      title="Does someone need to accept again?"
      note="Enter the version a person last accepted."
    >
      <div className="flex flex-wrap items-end gap-3">
        <NumBox label="Version they accepted" value={v} onChange={setV} min={0} />
        <Go disabled={whole(v) === null} onClick={() => setGo(whole(v))}>
          Check
        </Go>
      </div>
      {q.data !== null && (
        <Banner
          tone={d.mustAccept ? "warn" : "ok"}
          title={d.mustAccept ? "They must accept the new policy" : "They are up to date"}
        >
          The policy in force is version {str(d.version, "—")}.
        </Banner>
      )}
    </Section>
  );
}

/* ---------- config changes ---------- */

export function ConfigChangesPanel() {
  const [status, setStatus] = useState("requested");
  const q = useGet<unknown>(`${B}/config-changes?status=${status}`, [status]);
  const [key, setKey] = useState("");
  const [val, setVal] = useState("");
  const [why, setWhy] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data);
  const parse = (s: string): unknown => {
    const t = s.trim();
    if (t === "true") return true;
    if (t === "false") return false;
    if (t !== "" && Number.isFinite(Number(t))) return Number(t);
    return t;
  };
  return (
    <div className="space-y-4">
      <FormCard
        title="Ask for a setting to change"
        note="A second administrator must approve before anything changes."
        submit="Send for approval"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={key.trim().length < 2 || val.trim() === "" || why.trim().length < 5}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/config-changes`,
              "POST",
              { key: key.trim(), value: parse(val), reason: why.trim() },
              "Sent for approval.",
            )
          ) {
            setKey("");
            setVal("");
            setWhy("");
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Setting" value={key} onChange={setKey} max={120} />
          <Field
            label="New value"
            value={val}
            onChange={setVal}
            max={300}
            hint="Numbers and true/false are read as such."
          />
        </div>
        <Field
          label="Why"
          area
          rows={2}
          value={why}
          onChange={setWhy}
          max={500}
          hint="At least 5 characters."
        />
      </FormCard>
      <Section
        title="Requests"
        action={
          <Segmented
            name="Status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "requested", label: "Waiting" },
              { id: "approved", label: "Approved" },
              { id: "rejected", label: "Rejected" },
              { id: "withdrawn", label: "Withdrawn" },
            ]}
          />
        }
      >
        <Field
          label="Note for your decision (optional)"
          value={note}
          onChange={setNote}
          max={300}
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No requests with this status."
              title={(r) => `${str(r.key)} → ${plain(r.value)}`}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Why", v: str(r.reason) },
                { k: "Asked", v: when(str(r.createdAt)) },
                { k: "Decision note", v: str(r.decisionNote ?? r.note) },
              ]}
              actions={(r) =>
                str(r.status) === "requested" ? (
                  <span className="flex flex-wrap gap-3">
                    <TwoStep
                      label="Approve"
                      sure="Yes, approve"
                      onYes={() =>
                        void act.run(
                          `${B}/config-changes/${str(r.id)}/decide`,
                          "POST",
                          { approve: true, ...(note.trim() ? { note: note.trim() } : {}) },
                          "Approved and applied.",
                        )
                      }
                    />
                    <TwoStep
                      label="Reject"
                      danger
                      sure="Yes, reject"
                      onYes={() =>
                        void act.run(
                          `${B}/config-changes/${str(r.id)}/decide`,
                          "POST",
                          { approve: false, ...(note.trim() ? { note: note.trim() } : {}) },
                          "Rejected.",
                        )
                      }
                    />
                    <TwoStep
                      label="Withdraw (mine)"
                      sure="Yes, withdraw"
                      onYes={() =>
                        void act.run(
                          `${B}/config-changes/${str(r.id)}/withdraw`,
                          "POST",
                          undefined,
                          "Withdrawn.",
                        )
                      }
                    />
                  </span>
                ) : null
              }
            />
          )}
        </Loaded>
        <Stats>
          <Stat label="Shown" value={rows.length} />
        </Stats>
      </Section>
    </div>
  );
}
