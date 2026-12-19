// A61 QBN019-QBN022 — who reviews a question and what they found: pick a reviewer, work through your own review queue,
// and answer the fixed fairness and accessibility checklists.
// Real routes (under /registry-qbn): POST|GET /questions/:id/reviewers, GET /reviews/mine, POST /reviews/:id/decide,
// POST|GET /questions/:id/fairness-review, POST|GET /questions/:id/accessibility-review.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field } from "../ui56";
import { Banner, clip, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { ItemList, Panel, idOf, stampOf } from "../ui59";
import { FormCard, Select } from "../ui60";
import { FactList, YesNoList, fullAnswers, iso, nice, rowsIn, tx, type Item } from "../ui61";
import { DateTimeField } from "../ui57";
import { QB, QuestionPick, useQuestions } from "./QbShared";

export const FAIRNESS: Item[] = [
  {
    id: "no_cultural_bias",
    label: "Free of cultural bias",
    hint: "Nobody needs a particular background to understand it.",
  },
  {
    id: "no_gender_stereotype",
    label: "No gender stereotypes",
    hint: "Roles and names are not assigned by gender.",
  },
  {
    id: "no_regional_assumption",
    label: "No regional assumptions",
    hint: "It does not assume a county, town or way of life.",
  },
  {
    id: "no_unneeded_idiom",
    label: "No unneeded idiom or slang",
    hint: "Plain wording a second-language reader can follow.",
  },
  {
    id: "fair_to_all_candidates",
    label: "Fair to every candidate",
    hint: "No group is advantaged or disadvantaged by how it is asked.",
  },
];
export const ACCESS: Item[] = [
  { id: "plain_language", label: "Plain language" },
  { id: "no_colour_only_cues", label: "Does not rely on colour alone" },
  { id: "alt_text_for_media", label: "Pictures and media have text alternatives" },
  { id: "readable_by_screen_reader", label: "Reads clearly with a screen reader" },
  { id: "time_allowance_reasonable", label: "The time allowed is reasonable" },
];

/* ---------- assign a reviewer ---------- */
function Assign({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  const dir = useDirectory();
  const [qid, setQid] = useState("");
  const [who, setWho] = useState("");
  const [due, setDue] = useState("");
  const list = useGet<unknown>(qid ? `${QB}/questions/${qid}/reviewers` : null, [qid]);
  const act = useAction(list.reload);
  const rows = rowsIn(list.data, "reviews", "items");
  const nameOf = (id: string) => dir.people.find((p) => p.id === id)?.email ?? "A colleague";
  return (
    <div className="space-y-3">
      <FormCard
        title="Ask someone to review a question"
        note="The reviewer sees it in their own queue. A question cannot be approved by the person who wrote it."
        submit="Assign reviewer"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!qid || !who}
        onSubmit={async () => {
          if (
            await act.run(
              `${QB}/questions/${qid}/reviewers`,
              "POST",
              { reviewerId: who, dueAt: iso(due) },
              "Reviewer assigned.",
            )
          ) {
            setWho("");
            setDue("");
          }
        }}
      >
        <QuestionPick questions={bank.questions} value={qid} onChange={setQid} />
        <PersonPicker
          labelText="Reviewer"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
          roles={[
            "TRAINER",
            "EXAMINATION_OFFICER",
            "QA_OFFICER",
            "DEPARTMENT_HEAD",
            "PROGRAMME_COORDINATOR",
            "EXTERNAL_EXAMINER",
          ]}
          hint="Type part of an e-mail address."
        />
        <DateTimeField label="Due by (optional)" value={due} onChange={setDue} />
      </FormCard>
      {qid && (
        <Panel title="Reviews of this question">
          <Loaded q={list}>
            {() => (
              <ItemList
                rows={rows}
                empty="Nobody has been asked to review this question yet."
                title={(r) => nameOf(str(r.reviewerId)) || "Reviewer"}
                status={(r) => tx(r, "status", "outcome")}
                meta={(r) => [
                  { k: "Asked", v: stampOf(r.createdAt) },
                  { k: "Due", v: stampOf(r.dueAt) },
                  { k: "Decided", v: stampOf(r.decidedAt) },
                  { k: "Note", v: clip(tx(r, "note"), 140) },
                ]}
              />
            )}
          </Loaded>
        </Panel>
      )}
    </div>
  );
}

/* ---------- my queue ---------- */
const OUTCOMES = [
  { id: "approved", label: "Approve it" },
  { id: "changes_requested", label: "Ask for changes" },
  { id: "declined", label: "Decline it" },
];
function Decide({ r, onDone }: { r: Rec; onDone: () => void }) {
  const [outcome, setOutcome] = useState("approved");
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  const needNote = outcome !== "approved";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <Select label="Your decision" value={outcome} onChange={setOutcome} options={OUTCOMES} />
      <Field
        label={needNote ? "What must change, or why you decline" : "Note (optional)"}
        area
        rows={2}
        value={note}
        onChange={setNote}
        hint={needNote ? "At least 10 characters." : undefined}
        max={1000}
      />
      <button
        type="button"
        disabled={act.busy || (needNote && note.trim().length < 10)}
        onClick={() =>
          act.run(
            `${QB}/reviews/${idOf(r)}/decide`,
            "POST",
            { outcome, note: note.trim() || null },
            "Decision recorded.",
          )
        }
        className="min-h-[40px] bg-navy px-3 py-1.5 text-sm text-white disabled:opacity-50"
      >
        {act.busy ? "Working…" : "Record decision"}
      </button>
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
    </div>
  );
}

function MyQueue() {
  const q = useGet<unknown>(`${QB}/reviews/mine`);
  const rows = useMemo(() => rowsIn(q.data, "reviews", "items"), [q.data]);
  return (
    <Panel
      title="Questions waiting for my review"
      note="Decisions are final once recorded; a question that needs changes goes back to its author."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing is waiting for you."
            title={(r) =>
              clip(
                tx(r, "prompt", "questionPrompt", "title") ||
                  (rec(r.question).prompt as string) ||
                  "A question",
                140,
              )
            }
            status={(r) => tx(r, "status")}
            meta={(r) => [
              { k: "Unit", v: tx(r, "unitCode", "unit") },
              { k: "Asked", v: stampOf(r.createdAt) },
              { k: "Due", v: stampOf(r.dueAt) },
            ]}
            tone={(r) =>
              typeof r.dueAt === "string" &&
              new Date(r.dueAt).getTime() < Date.now() &&
              !r.decidedAt
                ? "warn"
                : undefined
            }
            body={(r) =>
              str(r.status) === "pending" || str(r.status) === "assigned" || !r.decidedAt ? (
                <Decide r={r} onDone={q.reload} />
              ) : null
            }
          />
        )}
      </Loaded>
    </Panel>
  );
}

/* ---------- fairness and accessibility ---------- */
function Checklist({
  unitId,
  kind,
  items,
  title,
  intro,
}: {
  unitId: string;
  kind: "fairness-review" | "accessibility-review";
  items: Item[];
  title: string;
  intro: string;
}) {
  const bank = useQuestions(unitId);
  const [qid, setQid] = useState("");
  const [ans, setAns] = useState<Record<string, boolean | undefined>>({});
  const [note, setNote] = useState("");
  const latest = useGet<unknown>(qid ? `${QB}/questions/${qid}/${kind}` : null, [qid]);
  const act = useAction(latest.reload);
  const done = fullAnswers(items, ans);
  const failed = items.filter((i) => ans[i.id] === false);
  const needNote = failed.length > 0 && note.trim().length < 10;
  const prev = rec(latest.data);
  return (
    <FormCard
      title={title}
      note={intro}
      submit="Record review"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!qid || !done || needNote}
      onSubmit={async () => {
        if (
          done &&
          (await act.run(
            `${QB}/questions/${qid}/${kind}`,
            "POST",
            { checklist: done, note: note.trim() || null },
            "Review recorded.",
          ))
        ) {
          setAns({});
          setNote("");
        }
      }}
    >
      <QuestionPick
        questions={bank.questions}
        value={qid}
        onChange={(v) => {
          setQid(v);
          setAns({});
        }}
      />
      {qid && Object.keys(prev).length > 0 && (
        <div className="border border-line bg-cream/40 p-2">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-ink/55">
            Latest review on file
          </p>
          <FactList
            data={{ outcome: prev.outcome, reviewed: stampOf(prev.createdAt), note: prev.note }}
          />
        </div>
      )}
      <YesNoList
        legend="Does the question meet each point?"
        items={items}
        value={ans}
        onChange={setAns}
        yes="Meets it"
        no="Does not"
      />
      <Field
        label={
          failed.length
            ? `Explain the concern (${failed.map((f) => nice(f.id).toLowerCase()).join(", ")})`
            : "Note (optional)"
        }
        area
        rows={2}
        value={note}
        onChange={setNote}
        max={1000}
        hint={
          failed.length ? "Required when any point is not met: at least 10 characters." : undefined
        }
      />
      {done && !failed.length && (
        <Banner tone="ok">Every point is met. The review will be recorded as a pass.</Banner>
      )}
      {done && failed.length > 0 && (
        <Banner tone="warn">
          {failed.length} point{failed.length === 1 ? "" : "s"} not met. The review will be recorded
          as concerns and the question will show in the unit's list of concerns.
        </Banner>
      )}
    </FormCard>
  );
}

export default function QbReviews({ unitId }: { unitId: string }) {
  return (
    <div className="space-y-5">
      <MyQueue />
      <Assign unitId={unitId} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Checklist
          unitId={unitId}
          kind="fairness-review"
          items={FAIRNESS}
          title="Fairness review"
          intro="Answer every point. A question that fails any point needs a written reason."
        />
        <Checklist
          unitId={unitId}
          kind="accessibility-review"
          items={ACCESS}
          title="Accessibility review"
          intro="Check the question the way a learner using assistive technology would meet it."
        />
      </div>
    </div>
  );
}
