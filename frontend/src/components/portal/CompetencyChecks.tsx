// A56 — the quality checks an assessor makes on one piece of competency evidence: was the learner's declaration signed, is it authentic,
// is it current, is it valid / authentic / sufficient / current (the four rules of evidence), and what earlier attempts were there.
// Real routes (under /registry-cba): GET|POST /evidence/:id/declaration (read only here), GET|POST /evidence/:id/authenticity,
// GET|POST /evidence/:id/currency, GET|POST /evidence/:id/validity, GET /evidence/:id/resubmissions.
import { useState } from "react";
import { Badge } from "./Primitives";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import { Card, Check, Field, StatusPill, plural, stamp } from "./ui56";
import { Pick } from "./ui52";

const B = "/registry-cba";
const METHODS = [
  { id: "interview", label: "Interview with the learner" },
  { id: "work_sample", label: "Compared with other work samples" },
  { id: "third_party", label: "Confirmed by a third party (employer, supervisor)" },
  { id: "plagiarism_check", label: "Plagiarism check" },
  { id: "observation", label: "Direct observation" },
];
const OUTCOMES = [
  { id: "authentic", label: "Authentic: the learner's own work" },
  { id: "doubtful", label: "Doubtful: more checking is needed" },
  { id: "not_authentic", label: "Not authentic: not the learner's own work" },
];

type Declaration = {
  signed?: boolean;
  statement?: string;
  signedAt?: string | null;
  text?: string;
} | null;
type AuthRow = {
  id?: string;
  method: string;
  outcome: string;
  note?: string | null;
  createdAt?: string;
  reviewerId?: string;
};
type CurrencyRow = {
  status?: string;
  maxAgeMonths?: number;
  ageMonths?: number;
  createdAt?: string;
  note?: string | null;
} | null;
type ValidityRow = {
  id?: string;
  valid: boolean;
  authentic: boolean;
  sufficient: boolean;
  current: boolean;
  note?: string | null;
  createdAt?: string;
  decision?: string;
};
type Resub = {
  id?: string;
  version?: number;
  description?: string;
  createdAt?: string;
  at?: string;
}[];

function Declared({ id }: { id: string }) {
  const q = useGet<Declaration>(`${B}/evidence/${id}/declaration`, [id]);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="text-sm">
          {d && (d.signed ?? !!d.statement) ? (
            <>
              <p className="flex items-center gap-2">
                <Badge tone="ok">Learner signed</Badge>
                {d.signedAt && <span className="text-xs text-ink/60">{stamp(d.signedAt)}</span>}
              </p>
              {d.statement && (
                <blockquote className="mt-1 border-l-2 border-navy/40 bg-cream/60 px-3 py-1 text-xs">
                  {d.statement}
                </blockquote>
              )}
            </>
          ) : (
            <p className="flex items-center gap-2">
              <Badge tone="danger">Not signed</Badge>
              <span className="text-xs text-ink/70">
                The learner has not yet declared this is their own work.
              </span>
            </p>
          )}
        </div>
      )}
    </Loaded>
  );
}

function Authenticity({ id }: { id: string }) {
  const q = useGet<AuthRow[]>(`${B}/evidence/${id}/authenticity`, [id]);
  const [method, setMethod] = useState("");
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(q.reload);
  const needsNote = outcome && outcome !== "authentic";
  return (
    <div className="space-y-3">
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              `${B}/evidence/${id}/authenticity`,
              "POST",
              { method, outcome, note: note.trim() || null },
              "Authenticity check recorded.",
            )
          ) {
            setMethod("");
            setOutcome("");
            setNote("");
          }
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Pick
            label="How did you check?"
            value={method}
            onChange={setMethod}
            options={METHODS}
            none="Choose a method…"
          />
          <Pick
            label="What did you find?"
            value={outcome}
            onChange={setOutcome}
            options={OUTCOMES}
            none="Choose a finding…"
          />
        </div>
        <Field
          label={needsNote ? "What made you doubt it? (required)" : "Note (optional)"}
          area
          rows={2}
          value={note}
          onChange={setNote}
          max={1000}
        />
        {outcome === "not_authentic" && (
          <p className="border-l-2 border-red-400 bg-red-50 px-3 py-1 text-xs">
            A “not authentic” finding is reported to the registrar for follow-up.
          </p>
        )}
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || !method || !outcome || (!!needsNote && note.trim().length < 5)}
        >
          Record the check
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-xs text-ink/60">No authenticity checks yet.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {rows.map((r, i) => (
                <li
                  key={r.id ?? i}
                  className="flex flex-wrap items-center gap-2 border-b border-line py-1"
                >
                  <StatusPill status={r.outcome} />{" "}
                  <span>{METHODS.find((m) => m.id === r.method)?.label ?? r.method}</span>
                  <span className="text-ink/60">{stamp(r.createdAt)}</span>
                  {r.note && <span className="basis-full text-ink/70">{r.note}</span>}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Currency({ id }: { id: string }) {
  const q = useGet<CurrencyRow>(`${B}/evidence/${id}/currency`, [id]);
  const [months, setMonths] = useState("12");
  const act = useAction(q.reload);
  return (
    <div className="space-y-2">
      <Loaded q={q}>
        {(c) =>
          c ? (
            <p className="text-sm">
              <StatusPill status={c.status} />{" "}
              <span className="text-xs text-ink/60">
                {c.ageMonths !== undefined
                  ? `Evidence is ${plural(c.ageMonths, "month")} old. `
                  : ""}
                {c.maxAgeMonths ? `Limit ${c.maxAgeMonths} months.` : ""}
              </span>
            </p>
          ) : (
            <p className="text-xs text-ink/60">Currency has not been checked.</p>
          )
        }
      </Loaded>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await act.run(
            `${B}/evidence/${id}/currency`,
            "POST",
            { maxAgeMonths: Number(months) },
            "Currency checked.",
          );
        }}
      >
        <div className="w-48">
          <Pick
            label="Counts as current if made in the last"
            value={months}
            onChange={(v) => setMonths(v || "12")}
            options={[3, 6, 12, 18, 24, 36].map((m) => ({ id: String(m), label: `${m} months` }))}
            none="Choose…"
          />
        </div>
        <button className="btn-secondary disabled:opacity-50" disabled={act.busy}>
          Check currency
        </button>
      </form>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function Validity({ id }: { id: string }) {
  const q = useGet<ValidityRow[]>(`${B}/evidence/${id}/validity`, [id]);
  const [v, setV] = useState({ valid: true, authentic: true, sufficient: true, current: true });
  const [note, setNote] = useState("");
  const act = useAction(q.reload);
  const failed = Object.entries(v)
    .filter(([, ok]) => !ok)
    .map(([k]) => k);
  return (
    <div className="space-y-3">
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await act.run(
            `${B}/evidence/${id}/validity`,
            "POST",
            { ...v, note: note.trim() || null },
            "Decision recorded.",
          );
          setNote("");
        }}
      >
        <fieldset className="grid gap-1 sm:grid-cols-2">
          <legend className="text-sm font-medium">The four rules of evidence</legend>
          <Check
            label="Valid"
            hint="It covers what the competency asks for."
            checked={v.valid}
            onChange={(x) => setV({ ...v, valid: x })}
          />
          <Check
            label="Authentic"
            hint="It is the learner's own work."
            checked={v.authentic}
            onChange={(x) => setV({ ...v, authentic: x })}
          />
          <Check
            label="Sufficient"
            hint="There is enough of it."
            checked={v.sufficient}
            onChange={(x) => setV({ ...v, sufficient: x })}
          />
          <Check
            label="Current"
            hint="It shows present skills."
            checked={v.current}
            onChange={(x) => setV({ ...v, current: x })}
          />
        </fieldset>
        <Field
          label={failed.length ? `Say what is missing (${failed.join(", ")})` : "Note (optional)"}
          area
          rows={2}
          value={note}
          onChange={setNote}
          max={1000}
        />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || (failed.length > 0 && note.trim().length < 5)}
        >
          {failed.length ? "Record: evidence falls short" : "Record: evidence meets all four rules"}
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-xs text-ink/60">No decisions recorded yet.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {rows.map((r, i) => (
                <li
                  key={r.id ?? i}
                  className="flex flex-wrap items-center gap-2 border-b border-line py-1"
                >
                  {(["valid", "authentic", "sufficient", "current"] as const).map((k) => (
                    <Badge key={k} tone={r[k] ? "ok" : "danger"}>
                      {r[k] ? "" : "not "}
                      {k}
                    </Badge>
                  ))}
                  <span className="text-ink/60">{stamp(r.createdAt)}</span>
                  {r.note && <span className="basis-full text-ink/70">{r.note}</span>}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Attempts({ id }: { id: string }) {
  const q = useGet<Resub>(`${B}/evidence/${id}/resubmissions`, [id]);
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <p className="text-xs text-ink/60">This is the learner's first attempt.</p>
        ) : (
          <ol className="space-y-1 text-xs">
            {rows.map((r, i) => (
              <li key={r.id ?? i} className="border-l-2 border-navy/30 pl-2">
                Attempt {r.version ?? i + 2} · {stamp(r.at ?? r.createdAt)}
                {r.description ? ` · ${r.description}` : ""}
              </li>
            ))}
          </ol>
        )
      }
    </Loaded>
  );
}

const SECTIONS = [
  { id: "declaration", label: "Declaration" },
  { id: "authenticity", label: "Authenticity" },
  { id: "currency", label: "Currency" },
  { id: "validity", label: "Four rules" },
  { id: "attempts", label: "Attempts" },
];

export default function CompetencyChecks({ evidenceId }: { evidenceId: string }) {
  const [open, setOpen] = useState("declaration");
  return (
    <Card title="Quality checks on this evidence">
      <div role="tablist" aria-label="Evidence checks" className="mb-3 flex flex-wrap gap-1">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            role="tab"
            type="button"
            aria-selected={open === s.id}
            onClick={() => setOpen(s.id)}
            className={`min-h-[36px] px-3 py-1 text-sm ${open === s.id ? "bg-navy text-white" : "border border-line bg-white hover:border-navy"}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {open === "declaration" && <Declared id={evidenceId} />}
      {open === "authenticity" && <Authenticity id={evidenceId} />}
      {open === "currency" && <Currency id={evidenceId} />}
      {open === "validity" && <Validity id={evidenceId} />}
      {open === "attempts" && <Attempts id={evidenceId} />}
    </Card>
  );
}
