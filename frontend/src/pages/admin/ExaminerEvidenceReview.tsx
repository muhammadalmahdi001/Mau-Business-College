// A60 EXT010 — competency evidence review for external examiners: work through anonymous cases one at a time, see what the trainer decided and noted, and record a verdict
// (enough evidence, not enough, or needs more) with a note when it is not enough. An office view shows the totals for a programme.
// Real routes (under /registry-ext): GET /my/courses, GET /programmes/:id/evidence, POST /evidence/:id/review, GET /programmes/:id/evidence-summary.
// Student names are never in the answer; files and links are not opened to the examiner.
import { useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, useAction, useGet } from "../../components/portal/ui51";
import { Chip, Figure, FigureRow, Meter, StatusPill } from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  Hint,
  PageHeader,
  StackedBar,
  asArr,
  num,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Go, NoteBox, Options, idOf, pick, stampOf } from "../../components/portal/ui59";
import { Aside, State, listIn } from "../../components/portal/ui60";
import { getRole, useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-ext";
type Verdict = "sufficient" | "insufficient" | "needs_more";
const VERDICTS: { id: Verdict; label: string; note: string }[] = [
  {
    id: "sufficient",
    label: "There is enough evidence",
    note: "The work shows the competency was met.",
  },
  {
    id: "needs_more",
    label: "More evidence is needed",
    note: "The trainer should collect something further.",
  },
  {
    id: "insufficient",
    label: "The evidence is not enough",
    note: "It does not support the decision.",
  },
];
const verdictWord = (v: string) => VERDICTS.find((x) => x.id === v)?.label ?? v.replace(/_/g, " ");

function CaseCard({ c, onSaved, busyNext }: { c: Rec; onSaved: () => void; busyNext: () => void }) {
  const act = useAction(() => {
    onSaved();
    busyNext();
  });
  const mine = str(c.myVerdict);
  const [verdict, setVerdict] = useState<Verdict>((mine as Verdict) || "sufficient");
  useEffect(() => setVerdict((str(c.myVerdict) as Verdict) || "sufficient"), [c.id, c.myVerdict]);
  const needNote = verdict !== "sufficient";
  return (
    <div className="space-y-3 border border-line bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-ink/55">Case {pick(c, "caseCode")}</p>
          <h3 className="font-display text-lg">{pick(c, "competency")}</h3>
        </div>
        <div className="text-right text-sm">
          {mine ? (
            <State tone={mine === "sufficient" ? "ok" : "warn"}>
              You said: {verdictWord(mine)}
            </State>
          ) : (
            <State tone="neutral">Not reviewed yet</State>
          )}
          <p className="text-xs text-ink/60">Submitted {stampOf(c.submittedAt)}</p>
        </div>
      </div>
      <div>
        <p className="text-xs uppercase tracking-wide text-ink/55">What the learner submitted</p>
        <p className="mt-1 whitespace-pre-wrap text-sm">
          {pick(c, "description") || "No description was given."}
        </p>
        <p className="mt-1 text-xs text-ink/60">
          {num(c.files) === 0
            ? "No files attached."
            : num(c.files) === 1
              ? "1 file attached (not opened to examiners)."
              : `${num(c.files)} files attached (not opened to examiners).`}
        </p>
      </div>
      <div className="border-l-4 border-navy/40 bg-cream/50 p-3 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          The trainer decided <StatusPill status={pick(c, "trainerDecision")} />
        </p>
        {pick(c, "trainerNote") ? (
          <p className="mt-1">{pick(c, "trainerNote")}</p>
        ) : (
          <p className="mt-1 text-ink/60">The trainer left no note.</p>
        )}
      </div>
      <Options<Verdict>
        labelText="Your verdict"
        value={verdict}
        onChange={setVerdict}
        options={VERDICTS}
      />
      <NoteBox
        labelText={needNote ? "What is missing? (required)" : "A note (optional)"}
        submit={mine ? "Change my verdict" : "Save my verdict"}
        min={needNote ? 10 : 0}
        busy={act.busy}
        rows={3}
        hint="Be specific. The trainer and the examinations office will read this."
        onSubmit={async (note) => {
          await act.run(
            `${B}/evidence/${encodeURIComponent(idOf(c))}/review`,
            "POST",
            { verdict, note },
            "Verdict saved.",
          );
        }}
      />
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function ExaminerView() {
  const courses = useGet<unknown>(`${B}/my/courses`);
  const programmes = useGet<unknown>("/programmes");
  const [programme, setProgramme] = usePersisted("a60.evidence.programme", "");
  const q = useGet<Rec>(
    programme ? `${B}/programmes/${encodeURIComponent(programme)}/evidence` : null,
  );
  const [filter, setFilter] = useState<"todo" | "done" | "all">("todo");
  const [pickId, setPickId] = useState("");
  const names = useMemo(
    () =>
      new Set(
        asArr<Rec>(courses.data)
          .map((c) => str(c.programme))
          .filter(Boolean),
      ),
    [courses.data],
  );
  const options = useMemo(() => {
    const all = asArr<Rec>(programmes.data, "items", "programmes").map((p) => ({
      id: idOf(p),
      label: pick(p, "name", "title"),
    }));
    const mine = all.filter((p) => names.has(p.label));
    return mine.length ? mine : all;
  }, [programmes.data, names]);
  const cases = asArr<Rec>(q.data, "cases");
  const done = cases.filter((c) => str(c.myVerdict)).length;
  const counts = (v: string) => cases.filter((c) => str(c.myVerdict) === v).length;
  const shown = cases.filter((c) =>
    filter === "todo" ? !str(c.myVerdict) : filter === "done" ? !!str(c.myVerdict) : true,
  );
  const current = shown.find((c) => idOf(c) === pickId) ?? shown[0];
  const idx = current ? shown.findIndex((c) => idOf(c) === idOf(current)) : -1;
  const goNext = () => {
    const rest = cases.filter((c) => !str(c.myVerdict) && idOf(c) !== idOf(current ?? {}));
    if (rest[0]) setPickId(idOf(rest[0]));
  };
  return (
    <div className="space-y-4">
      <Aside title="How this works">
        You see competency evidence without learner names. Read what was submitted and the trainer's
        decision, then give your verdict. Anything other than “enough” needs a note saying what is
        missing.
      </Aside>
      <Loaded q={programmes}>
        {() => (
          <div className="max-w-xl">
            <Pick
              label="Programme"
              value={programme}
              onChange={(v) => {
                setProgramme(v);
                setPickId("");
              }}
              options={options}
              none="Choose a programme…"
            />
          </div>
        )}
      </Loaded>
      {programme && (
        <Loaded q={q}>
          {() => (
            <>
              <FigureRow>
                <Figure label="Cases" value={cases.length} />
                <Figure
                  label="Reviewed"
                  value={`${done} of ${cases.length}`}
                  tone={done === cases.length && cases.length ? "ok" : undefined}
                />
                <Figure
                  label="Not enough"
                  value={counts("insufficient") + counts("needs_more")}
                  tone={counts("insufficient") + counts("needs_more") ? "warn" : undefined}
                />
                <Figure label="Still to do" value={cases.length - done} />
              </FigureRow>
              <Meter
                value={done}
                max={Math.max(1, cases.length)}
                label={`${done} of ${cases.length} reviewed`}
              />
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Which cases"
              >
                <Chip
                  on={filter === "todo"}
                  onClick={() => setFilter("todo")}
                  count={cases.length - done}
                >
                  To review
                </Chip>
                <Chip on={filter === "done"} onClick={() => setFilter("done")} count={done}>
                  Reviewed
                </Chip>
                <Chip on={filter === "all"} onClick={() => setFilter("all")} count={cases.length}>
                  All
                </Chip>
              </div>
              {cases.length === 0 ? (
                <Banner>This programme has no competency evidence yet.</Banner>
              ) : shown.length === 0 ? (
                <Banner tone="ok" title="Nothing left in this list">
                  {filter === "todo" ? "You have reviewed every case." : "No cases here."}
                </Banner>
              ) : (
                <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
                  <ol
                    className="max-h-[32rem] space-y-1 overflow-y-auto border border-line bg-white p-1"
                    aria-label="Cases"
                  >
                    {shown.map((c, i) => (
                      <li key={idOf(c)}>
                        <button
                          type="button"
                          onClick={() => setPickId(idOf(c))}
                          aria-current={current && idOf(c) === idOf(current)}
                          className={`w-full px-2 py-2 text-left text-sm ${current && idOf(c) === idOf(current) ? "bg-cream font-medium" : "hover:bg-cream/50"}`}
                        >
                          <span className="block">
                            {i + 1}. {pick(c, "competency")}
                          </span>
                          <span className="block text-xs text-ink/60">
                            {pick(c, "caseCode")} ·{" "}
                            {str(c.myVerdict) ? verdictWord(str(c.myVerdict)) : "to review"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  <div className="space-y-3">
                    {current && <CaseCard c={current} onSaved={q.reload} busyNext={goNext} />}
                    <div className="flex items-center justify-between">
                      <Go quiet disabled={idx <= 0} onClick={() => setPickId(idOf(shown[idx - 1]))}>
                        ← Previous
                      </Go>
                      <span className="text-xs text-ink/60">
                        {idx + 1} of {shown.length}
                      </span>
                      <Go
                        quiet
                        disabled={idx < 0 || idx >= shown.length - 1}
                        onClick={() => setPickId(idOf(shown[idx + 1]))}
                      >
                        Next →
                      </Go>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </Loaded>
      )}
      <Hint>
        Your reviews are saved the moment you press the button and can be changed later while your
        access lasts.
      </Hint>
    </div>
  );
}

function OfficeView() {
  const programmes = useGet<unknown>("/programmes");
  const [programme, setProgramme] = usePersisted("a60.evidence.office", "");
  const q = useGet<Rec>(
    programme ? `${B}/programmes/${encodeURIComponent(programme)}/evidence-summary` : null,
  );
  const options = listIn(programmes.data).map((p) => ({
    id: idOf(p),
    label: pick(p, "name", "title"),
  }));
  const d = q.data ?? {};
  const total = num(d.total);
  return (
    <div className="space-y-4">
      <Aside>
        This shows how external examiners judged the competency evidence of a programme. The office
        sees only counts, never learner names.
      </Aside>
      <div className="max-w-xl">
        <Pick
          label="Programme"
          value={programme}
          onChange={setProgramme}
          options={options}
          none="Choose a programme…"
        />
      </div>
      {programme && (
        <Loaded q={q}>
          {() => (
            <>
              <FigureRow>
                <Figure label="Cases judged" value={total} />
                <Figure label="Enough evidence" value={num(d.sufficient)} tone="ok" />
                <Figure
                  label="More needed"
                  value={num(d.needsMore)}
                  tone={num(d.needsMore) ? "warn" : undefined}
                />
                <Figure
                  label="Not enough"
                  value={num(d.insufficient)}
                  tone={num(d.insufficient) ? "danger" : undefined}
                />
              </FigureRow>
              {total > 0 ? (
                <StackedBar
                  label="Examiner verdicts"
                  parts={[
                    { label: "Enough", value: num(d.sufficient), tone: "ok" },
                    { label: "More needed", value: num(d.needsMore), tone: "warn" },
                    { label: "Not enough", value: num(d.insufficient), tone: "danger" },
                  ]}
                />
              ) : (
                <Banner>No examiner has reviewed evidence in this programme yet.</Banner>
              )}
              {total > 0 && (num(d.insufficient) + num(d.needsMore)) / total > 0.25 && (
                <Banner tone="warn" title="More than a quarter of the cases were questioned">
                  Ask the programme coordinator to look at how evidence is collected.
                </Banner>
              )}
            </>
          )}
        </Loaded>
      )}
    </div>
  );
}

export default function ExaminerEvidenceReview() {
  const userName = useCurrentUserName();
  const examiner = getRole() === "EXTERNAL_EXAMINER";
  return (
    <PortalShell
      role={examiner ? "External examiner" : "Administration"}
      links={links}
      userName={userName}
    >
      <PageHeader
        title="Competency evidence review"
        intro={
          examiner
            ? "Review the evidence behind competency decisions, one case at a time."
            : "See how external examiners judged the competency evidence of a programme."
        }
      />
      <div className="mt-4">
        <PortalSection title={examiner ? "Cases" : "Examiner verdicts"}>
          {examiner ? <ExaminerView /> : <OfficeView />}
        </PortalSection>
      </div>
    </PortalShell>
  );
}
