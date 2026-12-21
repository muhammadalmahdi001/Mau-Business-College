// A56 — the learner's academic integrity centre: read and acknowledge the integrity policy, make the declarations an assessment asks for before submitting
// (own work, resources used, AI use), check an essay's citations before handing it in, and complete any learning tasks given after a case.
// Real routes (under /registry-int45): GET /policies, GET /policies/:id, GET /policy-acknowledgements/pending, GET /policy-acknowledgements/mine,
// POST /policies/:id/acknowledge, GET /assessments/:id/declarations/status, GET /assessments/:id/declarations/mine, POST /assessments/:id/declarations,
// POST /citation-check/text, GET /remediation/mine, POST /remediation/:id/submit, GET /false-positives/mine. Assessments come from GET /exams/available/mine.
// Replaces generated forms for INT003 policy display, INT004 acknowledgement, INT006-INT009 declarations, INT010 citation checks, INT028 remediation.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Check,
  Chip,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  SubHead,
  dayOnly,
  plural,
  stamp,
  useCall,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-int45";
type Policy = {
  id: string;
  title: string;
  version: number;
  effectiveDate?: string | null;
  documentUrl?: string | null;
};
type Pending = { phrase: string; pending: { id: string; title: string; version: number }[] };
type Ack = { id: string; policyId: string; version: number; ackedAt: string };
type Status = {
  kinds: string[];
  missing: string[];
  ready: boolean;
  rules: {
    resources: {
      openBook: boolean;
      resources: string[];
      collaboration: string;
      notes?: string | null;
    } | null;
    ai: {
      level: string;
      allowedUses: string[];
      disclosureRequired: boolean;
      notes?: string | null;
    } | null;
  };
};
type Declared = {
  id: string;
  kind: string;
  statement: string;
  createdAt: string;
  payload: Record<string, unknown>;
}[];
type Available = { id: string; title: string; courseTitle: string };
type Cite = {
  inText: number;
  references: number;
  hasReferenceList: boolean;
  missingReferences: string[];
  unusedReferences: string[];
  uncitedQuotes: number;
  score: number;
  verdict: string;
};
type Remed = {
  id: string;
  title: string;
  kind: string;
  status: string;
  dueAt?: string | null;
  evidence?: string | null;
  completedAt?: string | null;
};
type Flag = { id: string; status: string; reason: string; createdAt: string };

const TABS = [
  { id: "policy", label: "Integrity policy" },
  { id: "declare", label: "Declarations" },
  { id: "cite", label: "Citation checker" },
  { id: "tasks", label: "Learning tasks" },
];

/* ---------- policy ---------- */
function PolicyReader({
  id,
  version,
  onClose,
}: {
  id: string;
  version?: number;
  onClose: () => void;
}) {
  const q = useGet<Policy>(`${B}/policies/${id}`, [id]);
  return (
    <Loaded q={q}>
      {(p) => (
        <Card
          title={`${p.title} · version ${version ?? p.version}`}
          action={
            <button type="button" className="text-sm underline" onClick={onClose}>
              Close
            </button>
          }
        >
          <p className="text-sm text-ink/70">
            {p.effectiveDate ? `In force from ${dayOnly(p.effectiveDate)}. ` : ""}Opening a policy
            is recorded so the college can show you were given it.
          </p>
          {p.documentUrl ? (
            <a
              className="btn-secondary mt-3 inline-block"
              href={p.documentUrl}
              target="_blank"
              rel="noreferrer"
            >
              Read the full policy
            </a>
          ) : (
            <p className="mt-2 text-sm">
              The document has no file attached. Ask your registrar for a copy.
            </p>
          )}
        </Card>
      )}
    </Loaded>
  );
}

function Policies() {
  const list = useGet<Policy[]>(`${B}/policies`);
  const pend = useGet<Pending>(`${B}/policy-acknowledgements/pending`);
  const mine = useGet<Ack[]>(`${B}/policy-acknowledgements/mine`);
  const act = useAction(() => {
    pend.reload();
    mine.reload();
  });
  const [open, setOpen] = useState("");
  const [agree, setAgree] = useState<Record<string, boolean>>({});
  const titleOf = new Map((list.data ?? []).map((p) => [p.id, p.title]));
  return (
    <div className="space-y-5">
      <Loaded q={pend}>
        {(p) =>
          p.pending.length === 0 ? (
            <Card tone="ok" title="You are up to date">
              <p className="text-sm">
                You have acknowledged the current version of every integrity policy.
              </p>
            </Card>
          ) : (
            <Card tone="warn" title={`${plural(p.pending.length, "policy")} to acknowledge`}>
              <ul className="space-y-3">
                {p.pending.map((x) => (
                  <li key={x.id} className="border border-line bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {x.title}{" "}
                        <span className="font-normal text-ink/60">· version {x.version}</span>
                      </span>
                      <button
                        type="button"
                        className="text-sm text-navy underline"
                        onClick={() => setOpen(open === x.id ? "" : x.id)}
                      >
                        {open === x.id ? "Hide" : "Read it"}
                      </button>
                    </div>
                    {open === x.id && (
                      <div className="mt-2">
                        <PolicyReader id={x.id} version={x.version} onClose={() => setOpen("")} />
                      </div>
                    )}
                    <div className="mt-2 space-y-2">
                      <Check
                        label={p.phrase}
                        checked={!!agree[x.id]}
                        onChange={(v) => setAgree({ ...agree, [x.id]: v })}
                      />
                      <button
                        type="button"
                        className="btn-primary disabled:opacity-50"
                        disabled={!agree[x.id] || act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/policies/${x.id}/acknowledge`,
                            "POST",
                            { statement: p.phrase },
                            "Thank you. Your acknowledgement is recorded.",
                          )
                        }
                      >
                        Acknowledge
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <Notice msg={act.msg} err={act.err} />
            </Card>
          )
        }
      </Loaded>
      <SubHead title="All integrity policies" />
      <Loaded q={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No policies published"
              hint="Published academic integrity policies will appear here."
            />
          ) : (
            <ul className="space-y-2">
              {rows.map((p) => (
                <li key={p.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">
                      {p.title}{" "}
                      <span className="font-normal text-ink/60">· version {p.version}</span>
                    </span>
                    <button
                      type="button"
                      className="text-navy underline"
                      onClick={() => setOpen(open === p.id ? "" : p.id)}
                    >
                      {open === p.id ? "Hide" : "Open"}
                    </button>
                  </div>
                  {open === p.id && (
                    <div className="mt-2">
                      <PolicyReader id={p.id} onClose={() => setOpen("")} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Card title="What you have acknowledged">
        <Loaded q={mine}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">Nothing yet.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((a) => (
                  <li key={a.id} className="flex justify-between border-b border-line py-1">
                    <span>
                      {titleOf.get(a.policyId) ?? "Policy"} · version {a.version}
                    </span>
                    <span className="text-xs text-ink/60">{stamp(a.ackedAt)}</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- declarations ---------- */
const AI_USE_WORDS: Record<string, string> = {
  brainstorm: "Brainstorming ideas",
  outline: "Planning an outline",
  explain_concepts: "Explaining concepts",
  grammar_check: "Checking grammar",
  code_help: "Help with code",
  draft_text: "Drafting text",
};
const AI_LEVEL_WORDS: Record<string, string> = {
  none: "AI is not allowed",
  planning: "AI allowed for planning only",
  editing: "AI allowed for planning and editing",
  full: "AI allowed for any of these uses",
};
const COLLAB_WORDS: Record<string, string> = {
  none: "Work alone",
  discuss: "You may discuss ideas",
  pair: "You may work in pairs",
  group: "Group work is allowed",
};

function DeclareOriginality({
  id,
  done,
  onDone,
}: {
  id: string;
  done?: Declared[number];
  onDone: () => void;
}) {
  const [own, setOwn] = useState<boolean | null>(null);
  const [why, setWhy] = useState("");
  const act = useAction(onDone);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `${B}/assessments/${id}/declarations`,
          "POST",
          {
            kind: "originality",
            payload: own ? { original: true } : { original: false, explanation: why.trim() },
          },
          "Declaration saved.",
        );
      }}
    >
      <fieldset>
        <legend className="text-sm font-medium">Is this work your own?</legend>
        <label className="mt-1 flex items-center gap-2 text-sm">
          <input type="radio" name="own" checked={own === true} onChange={() => setOwn(true)} />{" "}
          Yes, it is entirely my own work, apart from what I have cited.
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="own" checked={own === false} onChange={() => setOwn(false)} />{" "}
          Part of it is not my own work.
        </label>
      </fieldset>
      {own === false && (
        <Field
          label="What is not yours, and whose is it?"
          area
          rows={3}
          value={why}
          onChange={setWhy}
          max={500}
          hint="At least 10 characters. Being honest here is always better than being found out."
        />
      )}
      {done && (
        <p className="text-xs text-ink/60">
          You declared this on {stamp(done.createdAt)}. Saving again replaces it.
        </p>
      )}
      <button
        className="btn-primary disabled:opacity-50"
        disabled={act.busy || own === null || (own === false && why.trim().length < 10)}
      >
        {done ? "Update declaration" : "Make declaration"}
      </button>
      <Notice msg={act.msg} err={act.err} />
    </form>
  );
}

function DeclareResources({
  id,
  allowed,
  done,
  onDone,
}: {
  id: string;
  allowed: string[];
  done?: Declared[number];
  onDone: () => void;
}) {
  const [used, setUsed] = useState<string[]>(
    Array.isArray(done?.payload.used) ? (done?.payload.used as string[]) : [],
  );
  const [none, setNone] = useState(false);
  const act = useAction(onDone);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `${B}/assessments/${id}/declarations`,
          "POST",
          { kind: "resources", payload: { used: none ? [] : used } },
          "Declaration saved.",
        );
      }}
    >
      <fieldset>
        <legend className="text-sm font-medium">Which allowed resources did you use?</legend>
        <div className="mt-1 space-y-1">
          {allowed.map((r) => (
            <Check
              key={r}
              label={r}
              disabled={none}
              checked={used.includes(r)}
              onChange={(v) => setUsed(v ? [...used, r] : used.filter((x) => x !== r))}
            />
          ))}
          <Check
            label="I used none of them"
            checked={none}
            onChange={(v) => {
              setNone(v);
              if (v) setUsed([]);
            }}
          />
        </div>
      </fieldset>
      <button
        className="btn-primary disabled:opacity-50"
        disabled={act.busy || (!none && used.length === 0)}
      >
        {done ? "Update declaration" : "Make declaration"}
      </button>
      <Notice msg={act.msg} err={act.err} />
    </form>
  );
}

function DeclareAi({
  id,
  rule,
  done,
  onDone,
}: {
  id: string;
  rule: NonNullable<Status["rules"]["ai"]>;
  done?: Declared[number];
  onDone: () => void;
}) {
  const [used, setUsed] = useState<boolean | null>(
    typeof done?.payload.used === "boolean" ? (done?.payload.used as boolean) : null,
  );
  const [uses, setUses] = useState<string[]>(
    Array.isArray(done?.payload.uses) ? (done?.payload.uses as string[]) : [],
  );
  const [desc, setDesc] = useState(String(done?.payload.description ?? ""));
  const act = useAction(onDone);
  const needDesc = used && rule.disclosureRequired;
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `${B}/assessments/${id}/declarations`,
          "POST",
          {
            kind: "ai",
            payload: used ? { used: true, uses, description: desc.trim() } : { used: false },
          },
          "Declaration saved.",
        );
      }}
    >
      <p className="border-l-2 border-navy/40 bg-cream/60 px-3 py-2 text-sm">
        <strong>{AI_LEVEL_WORDS[rule.level] ?? rule.level}.</strong>
        {rule.allowedUses.length > 0 && (
          <> Allowed: {rule.allowedUses.map((u) => AI_USE_WORDS[u] ?? u).join(", ")}.</>
        )}
        {rule.notes ? ` ${rule.notes}` : ""}
      </p>
      <fieldset>
        <legend className="text-sm font-medium">Did you use AI tools for this assessment?</legend>
        <label className="mt-1 flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="aiused"
            checked={used === false}
            onChange={() => setUsed(false)}
          />{" "}
          No
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="aiused"
            checked={used === true}
            onChange={() => setUsed(true)}
          />{" "}
          Yes
        </label>
      </fieldset>
      {used && (
        <>
          <fieldset>
            <legend className="text-sm font-medium">What for?</legend>
            <div className="mt-1 space-y-1">
              {Object.keys(AI_USE_WORDS).map((u) => (
                <Check
                  key={u}
                  label={AI_USE_WORDS[u]}
                  hint={
                    rule.allowedUses.includes(u) ? undefined : "Not allowed for this assessment"
                  }
                  checked={uses.includes(u)}
                  onChange={(v) => setUses(v ? [...uses, u] : uses.filter((x) => x !== u))}
                />
              ))}
            </div>
          </fieldset>
          <Field
            label={
              rule.disclosureRequired
                ? "Describe how you used it (required)"
                : "Describe how you used it (optional)"
            }
            area
            rows={3}
            value={desc}
            onChange={setDesc}
            max={500}
          />
        </>
      )}
      <button
        className="btn-primary disabled:opacity-50"
        disabled={
          act.busy ||
          used === null ||
          (!!used && uses.length === 0) ||
          (!!needDesc && desc.trim().length < 10)
        }
      >
        {done ? "Update declaration" : "Make declaration"}
      </button>
      <Notice msg={act.msg} err={act.err} />
    </form>
  );
}

function DeclarationsFor({ id }: { id: string }) {
  const st = useGet<Status>(`${B}/assessments/${id}/declarations/status`, [id]);
  const mine = useGet<Declared>(`${B}/assessments/${id}/declarations/mine`, [id]);
  const reload = () => {
    st.reload();
    mine.reload();
  };
  return (
    <Loaded q={st}>
      {(s) => {
        const byKind = new Map((mine.data ?? []).map((d) => [d.kind, d]));
        const sections = [
          {
            kind: "originality",
            title: "Originality",
            body: <DeclareOriginality id={id} done={byKind.get("originality")} onDone={reload} />,
          },
          ...(s.rules.resources
            ? [
                {
                  kind: "resources",
                  title: "Resources used",
                  body: (
                    <div className="space-y-2">
                      <p className="text-sm">
                        {s.rules.resources.openBook
                          ? "This is an open-book assessment."
                          : "This is a closed-book assessment."}{" "}
                        {COLLAB_WORDS[s.rules.resources.collaboration] ??
                          s.rules.resources.collaboration}
                        .{s.rules.resources.notes ? ` ${s.rules.resources.notes}` : ""}
                      </p>
                      <DeclareResources
                        id={id}
                        allowed={s.rules.resources.resources}
                        done={byKind.get("resources")}
                        onDone={reload}
                      />
                    </div>
                  ),
                },
              ]
            : []),
          ...(s.rules.ai
            ? [
                {
                  kind: "ai",
                  title: "Use of AI",
                  body: (
                    <DeclareAi id={id} rule={s.rules.ai} done={byKind.get("ai")} onDone={reload} />
                  ),
                },
              ]
            : []),
        ];
        return (
          <div className="space-y-4">
            {s.ready ? (
              <Card tone="ok" title="All declarations made">
                <p className="text-sm">You can submit this assessment.</p>
              </Card>
            ) : (
              <Card tone="warn" title="Before you can submit">
                <p className="text-sm">You still need to declare: {s.missing.join(", ")}.</p>
              </Card>
            )}
            {sections.map((x) => (
              <Card
                key={x.kind}
                title={x.title}
                action={
                  byKind.has(x.kind) ? (
                    <Badge tone="ok">Done</Badge>
                  ) : (
                    <Badge tone="warn">To do</Badge>
                  )
                }
              >
                {x.body}
              </Card>
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function Declarations() {
  const q = useGet<Available[]>("/exams/available/mine");
  const [id, setId] = useState("");
  const options = useMemo(
    () => (q.data ?? []).map((a) => ({ id: a.id, label: `${a.title} · ${a.courseTitle}` })),
    [q.data],
  );
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink/70">
        Some assessments ask you to declare that the work is your own, which resources you used and
        whether you used AI. They must be made before you can submit.
      </p>
      <div className="max-w-xl">
        <Pick
          label="Assessment"
          value={id}
          onChange={setId}
          options={options}
          none={options.length ? "Choose an assessment…" : "No assessments open to you"}
        />
      </div>
      {id && <DeclarationsFor key={id} id={id} />}
    </div>
  );
}

/* ---------- citation checker ---------- */
const VERDICT: Record<string, { label: string; tone: "ok" | "warn" | "danger"; hint: string }> = {
  complete: {
    label: "Citations look complete",
    tone: "ok",
    hint: "Every in-text citation has a reference, and the other way round.",
  },
  needs_attention: {
    label: "Needs attention",
    tone: "warn",
    hint: "Fix the items below before you submit.",
  },
  incomplete: {
    label: "Incomplete",
    tone: "danger",
    hint: "Many citations or references do not match. Check your referencing style.",
  },
};
function CitationChecker() {
  const [text, setText] = useState("");
  const call = useCall<Cite>();
  const r = call.data;
  const v = r ? (VERDICT[r.verdict] ?? VERDICT.needs_attention) : null;
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink/70">
        Paste your essay including its reference list. The checker matches each in-text citation
        such as (Otieno, 2022) or [3] against the references, and flags long quotes with no
        citation. Nothing you paste is saved or sent to your trainer.
      </p>
      <Field
        label="Your text"
        area
        rows={10}
        value={text}
        onChange={setText}
        max={200000}
        hint="Put the heading “References” above your reference list."
      />
      <button
        type="button"
        className="btn-primary disabled:opacity-50"
        disabled={call.busy || text.trim().length < 40}
        onClick={() => call.call(`${B}/citation-check/text`, "POST", { text })}
      >
        {call.busy ? "Checking…" : "Check my citations"}
      </button>
      <Notice err={call.err} />
      {r && v && (
        <div className="space-y-3">
          <Card tone={v.tone} title={`${v.label} · score ${r.score} of 100`}>
            <Meter value={r.score} label={`Citation score ${r.score}`} tone={v.tone} />
            <p className="mt-1 text-xs text-ink/70">{v.hint}</p>
          </Card>
          <FigureRow>
            <Figure label="In-text citations" value={r.inText} />
            <Figure
              label="References listed"
              value={r.references}
              tone={r.hasReferenceList ? undefined : "danger"}
              hint={r.hasReferenceList ? undefined : "No reference list found"}
            />
            <Figure
              label="Long quotes without a citation"
              value={r.uncitedQuotes}
              tone={r.uncitedQuotes ? "warn" : "ok"}
            />
          </FigureRow>
          <div className="grid gap-3 md:grid-cols-2">
            <Card
              title="Cited but not in your reference list"
              tone={r.missingReferences.length ? "warn" : undefined}
            >
              {r.missingReferences.length ? (
                <ul className="list-disc pl-5 text-sm">
                  {r.missingReferences.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/70">None.</p>
              )}
            </Card>
            <Card
              title="Listed but never cited"
              tone={r.unusedReferences.length ? "warn" : undefined}
            >
              {r.unusedReferences.length ? (
                <ul className="list-disc pl-5 text-sm">
                  {r.unusedReferences.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/70">None.</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- learning tasks ---------- */
function Task({ t, onDone }: { t: Remed; onDone: () => void }) {
  const [evidence, setEvidence] = useState("");
  const act = useAction(onDone);
  const open = t.status === "assigned" || t.status === "overdue" || t.status === "pending";
  return (
    <li
      className={`border p-3 ${t.status === "overdue" ? "border-red-300 bg-red-50/40" : "border-line bg-white"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">{t.title}</span>
        <span className="flex items-center gap-2">
          <span className="text-xs text-ink/60">
            {t.kind.replace(/_/g, " ")}
            {t.dueAt ? ` · due ${dayOnly(t.dueAt)}` : ""}
          </span>
          <StatusPill status={t.status} />
        </span>
      </div>
      {t.evidence && !open && <p className="mt-1 text-xs text-ink/70">You wrote: {t.evidence}</p>}
      {open && (
        <form
          className="mt-2 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${B}/remediation/${t.id}/submit`,
                "POST",
                { evidence },
                "Sent. Your trainer will check it.",
              )
            )
              setEvidence("");
          }}
        >
          <Field
            label="What did you do?"
            area
            rows={3}
            value={evidence}
            onChange={setEvidence}
            max={4000}
            hint="At least 20 characters. Say what you completed and what you learned."
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || evidence.trim().length < 20}
          >
            Send for checking
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      )}
    </li>
  );
}

function Tasks() {
  const q = useGet<Remed[]>(`${B}/remediation/mine`);
  const flags = useGet<Flag[]>(`${B}/false-positives/mine`);
  const [only, setOnly] = useState("all");
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink/70">
        After an integrity case, the college may give you learning tasks, such as a referencing
        workshop, instead of a penalty. They help you do better next time.
      </p>
      <Loaded q={q}>
        {(rows) => {
          const shown = rows.filter((r) => only === "all" || r.status === only);
          const statuses = Array.from(new Set(rows.map((r) => r.status)));
          return rows.length === 0 ? (
            <EmptyState title="No learning tasks" hint="You have nothing to do here." />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Chip on={only === "all"} onClick={() => setOnly("all")} count={rows.length}>
                  All
                </Chip>
                {statuses.map((s) => (
                  <Chip
                    key={s}
                    on={only === s}
                    onClick={() => setOnly(s)}
                    count={rows.filter((r) => r.status === s).length}
                  >
                    {s}
                  </Chip>
                ))}
              </div>
              <ul className="space-y-2">
                {shown.map((t) => (
                  <Task key={t.id} t={t} onDone={q.reload} />
                ))}
              </ul>
            </div>
          );
        }}
      </Loaded>
      <Card title="Similarity flags you raised">
        <Loaded q={flags}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">
                You have not asked for any similarity flag to be reviewed.
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((f) => (
                  <li
                    key={f.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1"
                  >
                    <span>{f.reason}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-ink/60">{dayOnly(f.createdAt)}</span>
                      <StatusPill status={f.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

export default function StudentIntegrityCentre() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("policy");
  const pend = useGet<Pending>(`${B}/policy-acknowledgements/pending`);
  const n = pend.data?.pending.length ?? 0;
  const tabs = TABS.map((t) => (t.id === "policy" && n ? { ...t, label: `${t.label} (${n})` } : t));
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Academic integrity centre</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Everything about doing your own honest work: the policy, the declarations before you submit,
        a citation checker, and any learning tasks you were given.
      </p>
      <div className="mt-4">
        <PortalSection title="Integrity">
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Integrity centre sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {tab === "policy" && <Policies />}
              {tab === "declare" && <Declarations />}
              {tab === "cite" && <CitationChecker />}
              {tab === "tasks" && <Tasks />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="studentIntegrityCentre" />
    </PortalShell>
  );
}
