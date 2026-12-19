// A56 — the learner's competency tracker: element-by-element progress towards each competency, the "this is my own work" declaration
// that has to be signed before an assessor will review evidence, and sending a corrected version of rejected evidence.
// Real routes: GET /registry-cba/progress/mine, GET /registry-cba/declaration-text, GET /registry-cba/evidence/unsigned/mine,
// POST /registry-cba/evidence/:id/declaration, POST /registry-cba/evidence/:id/resubmit, GET /registry-cba/evidence/:id/resubmissions,
// GET /competency/passport/mine (competency names), GET /competency/evidence/mine.
// Replaces generated forms for CBA015 progress, CBA016 declaration, CBA017 resubmission.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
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
} from "../../components/portal/ui56";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-cba";
type Element = { id: string; text: string; status: string; achievedAt?: string | null };
type Progress = {
  competencyId: string;
  total: number;
  achieved: number;
  inProgress: number;
  percent: number;
  state: string;
  elements: Element[];
};
type Passport = { competencyId: string; competency: { name: string } };
type Evidence = {
  id: string;
  description: string;
  status: string;
  evidenceUrl?: string | null;
  submittedAt: string;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  competency?: { name: string };
  competencyId?: string;
  files?: { assetId: string; name: string }[];
};
type Unsigned = { id: string; description: string }[];
type Resub = {
  id?: string;
  version?: number;
  description?: string;
  at?: string;
  createdAt?: string;
  evidenceUrl?: string | null;
}[];

const TABS = [
  { id: "progress", label: "My progress" },
  { id: "sign", label: "Sign declarations" },
  { id: "evidence", label: "My evidence" },
];
const ELEMENT_WORDS: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  achieved: "Achieved",
};
const ELEMENT_TONE: Record<string, "neutral" | "warn" | "ok"> = {
  not_started: "neutral",
  in_progress: "warn",
  achieved: "ok",
};

/* ---------- progress ---------- */
function ProgressCard({ p, name }: { p: Progress; name: string }) {
  const [open, setOpen] = useState(p.state !== "complete");
  return (
    <li className="border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base">{name}</h3>
          <p className="text-xs text-ink/60">
            {p.achieved} of {plural(p.total, "element")} achieved
            {p.inProgress ? ` · ${p.inProgress} in progress` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge
            tone={p.state === "complete" ? "ok" : p.state === "not_started" ? "neutral" : "warn"}
          >
            {p.state === "complete" ? "Competent in all elements" : `${p.percent}%`}
          </Badge>
          <button
            type="button"
            className="text-sm text-navy underline"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide elements" : "Show elements"}
          </button>
        </div>
      </div>
      <div className="mt-2">
        <Meter
          value={p.achieved}
          max={Math.max(1, p.total)}
          label={`${name}: ${p.percent}% achieved`}
          tone={p.state === "complete" ? "ok" : "warn"}
        />
      </div>
      {open && (
        <ol className="mt-3 space-y-1">
          {p.elements.map((e, i) => (
            <li
              key={e.id}
              className="flex flex-wrap items-start justify-between gap-2 border-b border-line py-1.5 text-sm"
            >
              <span>
                <span className="text-ink/50">{i + 1}.</span> {e.text}
              </span>
              <span className="flex items-center gap-2">
                {e.achievedAt && (
                  <span className="text-xs text-ink/60">{dayOnly(e.achievedAt)}</span>
                )}
                <Badge tone={ELEMENT_TONE[e.status] ?? "neutral"}>
                  {ELEMENT_WORDS[e.status] ?? e.status}
                </Badge>
              </span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

function MyProgress() {
  const q = useGet<Progress[]>(`${B}/progress/mine`);
  const passport = useGet<Passport[]>("/competency/passport/mine");
  const names = useMemo(
    () => new Map((passport.data ?? []).map((x) => [x.competencyId, x.competency.name])),
    [passport.data],
  );
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");
  return (
    <Loaded q={q}>
      {(rows) => {
        const done = rows.filter((r) => r.state === "complete").length;
        const els = rows.reduce((n, r) => n + r.total, 0);
        const ach = rows.reduce((n, r) => n + r.achieved, 0);
        const shown = rows.filter((r) =>
          filter === "all"
            ? true
            : filter === "done"
              ? r.state === "complete"
              : r.state !== "complete",
        );
        return (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Competencies started" value={rows.length} />
              <Figure label="Fully competent" value={done} tone={done ? "ok" : undefined} />
              <Figure label="Elements achieved" value={`${ach} of ${els}`} />
              <Figure label="Overall" value={els ? `${Math.round((ach / els) * 100)}%` : "—"} />
            </FigureRow>
            {rows.length === 0 ? (
              <EmptyState
                title="No progress recorded yet"
                hint="Your assessor records each element as you show it. Submit evidence from your competency passport to get started."
              />
            ) : (
              <>
                <div className="flex gap-2">
                  <Chip on={filter === "all"} onClick={() => setFilter("all")} count={rows.length}>
                    All
                  </Chip>
                  <Chip
                    on={filter === "open"}
                    onClick={() => setFilter("open")}
                    count={rows.length - done}
                  >
                    Still working
                  </Chip>
                  <Chip on={filter === "done"} onClick={() => setFilter("done")} count={done}>
                    Complete
                  </Chip>
                </div>
                <ul className="space-y-3">
                  {shown.map((p) => (
                    <ProgressCard
                      key={p.competencyId}
                      p={p}
                      name={names.get(p.competencyId) ?? "Competency"}
                    />
                  ))}
                </ul>
              </>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- declarations ---------- */
function SignCard({
  ev,
  text,
  onDone,
}: {
  ev: { id: string; description: string };
  text: string;
  onDone: () => void;
}) {
  const [agree, setAgree] = useState(false);
  const [statement, setStatement] = useState(text);
  const [edit, setEdit] = useState(false);
  const act = useAction(onDone);
  return (
    <li className="border border-line bg-white p-4">
      <p className="text-sm font-medium">{ev.description}</p>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (agree)
            await act.run(
              `${B}/evidence/${ev.id}/declaration`,
              "POST",
              { statement: statement.trim() },
              "Declaration signed. Your assessor can now review this evidence.",
            );
        }}
      >
        {edit ? (
          <Field
            label="Your declaration"
            area
            rows={3}
            value={statement}
            onChange={setStatement}
            max={600}
            hint="You may add details, for example where and when the work was done."
          />
        ) : (
          <blockquote className="border-l-2 border-navy/40 bg-cream/60 px-3 py-2 text-sm">
            {statement}
          </blockquote>
        )}
        <button
          type="button"
          className="text-xs text-navy underline"
          onClick={() => {
            if (edit) setStatement(text);
            setEdit(!edit);
          }}
        >
          {edit ? "Use the standard wording" : "Add my own details"}
        </button>
        <Check
          label="I confirm this is true. I understand that a false declaration is an academic offence."
          checked={agree}
          onChange={setAgree}
        />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={!agree || act.busy || statement.trim().length < 20}
        >
          {act.busy ? "Signing…" : "Sign declaration"}
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
    </li>
  );
}

function Declarations() {
  const un = useGet<Unsigned>(`${B}/evidence/unsigned/mine`);
  const txt = useGet<string | { text: string }>(`${B}/declaration-text`);
  const text =
    typeof txt.data === "string"
      ? txt.data
      : (txt.data?.text ??
        "I declare that this evidence is my own work, was produced by me in the circumstances described, and is a true record.");
  return (
    <Loaded q={un}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState
            title="Nothing to sign"
            hint="Evidence you submit appears here until you sign that it is your own work. Assessors cannot review it before then."
          />
        ) : (
          <div className="space-y-3">
            <p className="border-l-2 border-gold bg-gold/5 px-3 py-2 text-sm">
              {plural(rows.length, "piece")} of evidence will not be reviewed until you sign.
            </p>
            <ul className="space-y-3">
              {rows.map((r) => (
                <SignCard key={r.id} ev={r} text={text} onDone={un.reload} />
              ))}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
}

/* ---------- evidence and resubmission ---------- */
function History({ id }: { id: string }) {
  const q = useGet<Resub>(`${B}/evidence/${id}/resubmissions`, [id]);
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <p className="text-xs text-ink/60">You have not resubmitted this yet.</p>
        ) : (
          <ol className="space-y-1 text-xs">
            {rows.map((r, i) => (
              <li key={r.id ?? i} className="border-l-2 border-navy/30 pl-2">
                <span className="font-medium">Attempt {r.version ?? i + 2}</span> ·{" "}
                {stamp(r.at ?? r.createdAt)}
                {r.description ? ` · ${r.description}` : ""}
              </li>
            ))}
          </ol>
        )
      }
    </Loaded>
  );
}

function Resubmit({ ev, onDone }: { ev: Evidence; onDone: () => void }) {
  const [description, setDescription] = useState(ev.description);
  const [url, setUrl] = useState(ev.evidenceUrl ?? "");
  const act = useAction(onDone);
  const urlBad = url.trim() !== "" && !/^https?:\/\//i.test(url.trim());
  return (
    <form
      className="mt-3 space-y-3 border-t border-line pt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `${B}/evidence/${ev.id}/resubmit`,
          "POST",
          {
            description: description.trim(),
            ...(url.trim() ? { evidenceUrl: url.trim() } : {}),
            fileAssetIds: [],
          },
          "Sent again. You will need to sign the declaration once more.",
        );
      }}
    >
      <Field
        label="What has changed?"
        area
        rows={3}
        value={description}
        onChange={setDescription}
        max={2000}
        hint="Describe the new or corrected evidence. Say how it answers your assessor's note."
      />
      <Field
        label="Link to the corrected evidence (optional)"
        value={url}
        onChange={setUrl}
        placeholder="https://"
        hint={
          urlBad
            ? "The link must start with http:// or https://"
            : "A photo album, a video or a document online."
        }
      />
      <p className="text-xs text-ink/60">
        To attach new files, add them from your competency passport, then come back here to
        resubmit.
      </p>
      <button
        className="btn-primary disabled:opacity-50"
        disabled={act.busy || description.trim().length < 10 || urlBad}
      >
        Send corrected evidence
      </button>
      <Notice msg={act.msg} err={act.err} />
    </form>
  );
}

function EvidenceCard({ ev, onDone }: { ev: Evidence; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const rejected = ev.status === "rejected";
  return (
    <li
      className={`border p-3 ${rejected ? "border-red-300 bg-red-50/40" : "border-line bg-white"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{ev.competency?.name ?? "Competency"}</p>
          <p className="text-sm text-ink/80">{ev.description}</p>
          <p className="mt-1 text-xs text-ink/60">
            Sent {dayOnly(ev.submittedAt)}
            {ev.reviewedAt ? ` · reviewed ${dayOnly(ev.reviewedAt)}` : ""}
          </p>
        </div>
        <StatusPill status={ev.status === "accepted" ? "competent" : ev.status} />
      </div>
      {ev.reviewNote && (
        <p className="mt-2 border-l-2 border-gold bg-gold/5 px-3 py-1 text-sm">
          <span className="font-medium">Assessor’s note: </span>
          {ev.reviewNote}
        </p>
      )}
      {(ev.files ?? []).length > 0 && (
        <p className="mt-1 text-xs text-ink/60">
          Files: {(ev.files ?? []).map((f) => f.name).join(", ")}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
        <button
          type="button"
          className="text-navy underline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide attempts" : "Earlier attempts"}
        </button>
        {rejected && (
          <span className="text-xs text-red-700">You can send corrected evidence below.</span>
        )}
      </div>
      {open && (
        <div className="mt-2">
          <History id={ev.id} />
        </div>
      )}
      {rejected && <Resubmit ev={ev} onDone={onDone} />}
    </li>
  );
}

function MyEvidence() {
  const q = useGet<Evidence[]>("/competency/evidence/mine");
  const [filter, setFilter] = useState("all");
  return (
    <Loaded q={q}>
      {(rows) => {
        const statuses = Array.from(new Set(rows.map((r) => r.status)));
        const shown = rows.filter((r) => filter === "all" || r.status === filter);
        return (
          <div className="space-y-3">
            <SubHead title={plural(rows.length, "piece") + " of evidence"} />
            <div className="flex flex-wrap gap-2">
              <Chip on={filter === "all"} onClick={() => setFilter("all")} count={rows.length}>
                All
              </Chip>
              {statuses.map((s) => (
                <Chip
                  key={s}
                  on={filter === s}
                  onClick={() => setFilter(s)}
                  count={rows.filter((r) => r.status === s).length}
                >
                  {s}
                </Chip>
              ))}
            </div>
            {shown.length === 0 ? (
              <EmptyState
                title="No evidence here"
                hint="Submit evidence from your competency passport."
              />
            ) : (
              <ul className="space-y-2">
                {shown.map((e) => (
                  <EvidenceCard key={e.id} ev={e} onDone={q.reload} />
                ))}
              </ul>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

export default function StudentCompetencyTracker() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("progress");
  const unsigned = useGet<Unsigned>(`${B}/evidence/unsigned/mine`);
  const n = unsigned.data?.length ?? 0;
  const tabs = TABS.map((t) => (t.id === "sign" && n ? { ...t, label: `${t.label} (${n})` } : t));
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Competency tracker</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        See how far you are towards each competency, sign that your evidence is your own work, and
        send corrected evidence when an assessor asks for it.
      </p>
      <div className="mt-4">
        <PortalSection title="Competency">
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Competency tracker sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {tab === "progress" && <MyProgress />}
              {tab === "sign" && <Declarations />}
              {tab === "evidence" && <MyEvidence />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="studentCompetencyTracker" />
    </PortalShell>
  );
}
