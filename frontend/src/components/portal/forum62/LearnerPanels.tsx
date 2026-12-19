// A62 COL — what a learner does around a discussion: their grade, their own reports, peer feedback, group assignments and a private harassment report.
// Real routes (under /registry-col44): GET /topics/:id/my-grade, GET /reports/mine, GET /courses/:id/interactions/mine, GET /courses/:id/peer-rubrics, POST /peer-rubrics/:id/feedback,
// GET /peer-rubrics/:id/received, GET /peer-rubrics/:id/todo, GET /group-assignments/mine, POST /groups/:id/assignments/:aid/submit, GET /groups/:id/assignment-status,
// POST /harassment, GET /harassment/mine.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { FactList, nice } from "../ui61";
import { PersonPicker, useDirectory } from "../ui58";
import { NumBox, ResultView, Section, Stat, Stats, real } from "../ui62";

const B = "/registry-col44";

export function MyGradePanel({ topicId }: { topicId: string }) {
  const q = useGet<unknown>(`${B}/topics/${topicId}/my-grade`, [topicId]);
  return (
    <Section title="My grade for this discussion">
      <Loaded q={q}>
        {(raw) => {
          const g = rec(raw);
          if (g.graded === false || g.score === null || g.score === undefined)
            return (
              <p className="text-sm text-ink/70">
                {str(
                  g.message,
                  "This topic is not graded, or your contribution has not been marked yet.",
                )}
              </p>
            );
          return (
            <div className="space-y-2">
              <Stats>
                <Stat
                  label="Score"
                  value={`${num(g.score)} / ${num(g.gradeMax ?? g.max)}`}
                  tone="ok"
                />
              </Stats>
              {num(g.gradeMax ?? g.max) > 0 && (
                <Meter
                  label="Score out of the total"
                  value={num(g.score)}
                  max={num(g.gradeMax ?? g.max)}
                />
              )}
              {str(g.feedback) && (
                <p className="border border-line bg-white p-3 text-sm">{str(g.feedback)}</p>
              )}
              <ResultView data={g} skip={["score", "gradeMax", "max", "feedback", "graded"]} />
            </div>
          );
        }}
      </Loaded>
    </Section>
  );
}

export function MyReportsPanel() {
  const q = useGet<unknown>(`${B}/reports/mine`);
  const rows = asArr<Rec>(q.data);
  return (
    <Section title="Reports I have made" note="What happened to the posts you reported.">
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="You have not reported anything."
            title={(r) => `${nice(str(r.category))} · ${when(str(r.createdAt))}`}
            status={(r) => str(r.status)}
            body={(r) => <p>{str(r.detail)}</p>}
            meta={(r) => [
              { k: "Outcome", v: str(r.resolution ?? r.outcome) },
              { k: "Handled by level", v: r.level !== undefined ? String(num(r.level)) : "" },
            ]}
          />
        )}
      </Loaded>
    </Section>
  );
}

export function InteractionsPanel({ courseId }: { courseId: string }) {
  const q = useGet<unknown>(`${B}/courses/${courseId}/interactions/mine`, [courseId]);
  return (
    <Section
      title="How I have taken part"
      note="Your posts, replies and the people you have talked with in this course."
    >
      <Loaded q={q}>{(d) => <ResultView data={d} caption="My interactions" />}</Loaded>
    </Section>
  );
}

/* ---------- peer feedback ---------- */

function PeerRubric({ r }: { r: Rec }) {
  const id = str(r.id);
  const todo = useGet<unknown>(`${B}/peer-rubrics/${id}/todo`, [id]);
  const got = useGet<unknown>(`${B}/peer-rubrics/${id}/received`, [id]);
  const crit = asArr<Rec>(r.criteria);
  const [who, setWho] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const act = useAction(() => {
    todo.reload();
    got.reload();
  });
  const dir = useDirectory();
  const waiting = asArr<Rec>(rec(todo.data).todo ?? rec(todo.data).reviewees ?? todo.data);
  const bad = crit.find((c) => {
    const v = real(scores[str(c.key)] ?? "");
    return v === null || v < 0 || v > num(c.max);
  });
  const received = asArr<Rec>(rec(got.data).feedback ?? rec(got.data).received ?? got.data);
  return (
    <div className="space-y-3">
      <Section title="Peers I still need to review">
        <Loaded q={todo}>
          {() =>
            waiting.length ? (
              <ul className="space-y-1 text-sm">
                {waiting.map((w) => (
                  <li key={str(w.userId ?? w.id)}>
                    <button
                      type="button"
                      className="min-h-[44px] text-navy underline"
                      onClick={() => setWho(str(w.userId ?? w.id))}
                    >
                      {str(w.name ?? w.email ?? w.userId)}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-forest">You have reviewed everyone you were given.</p>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Give feedback"
        note="Score each criterion honestly. Your name is shown to your peer only if your trainer set this review that way."
        submit="Send feedback"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!who || !!bad}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/peer-rubrics/${id}/feedback`,
              "POST",
              {
                revieweeId: who,
                scores: Object.fromEntries(
                  crit.map((c) => [str(c.key), real(scores[str(c.key)] ?? "") ?? 0]),
                ),
                ...(note.trim() ? { comment: note.trim() } : {}),
              },
              "Feedback sent.",
            )
          ) {
            setWho("");
            setScores({});
            setNote("");
          }
        }}
      >
        <PersonPicker
          labelText="Who are you reviewing"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
        />
        <div className="flex flex-wrap gap-3">
          {crit.map((c) => (
            <NumBox
              key={str(c.key)}
              label={str(c.label)}
              value={scores[str(c.key)] ?? ""}
              onChange={(v) => setScores({ ...scores, [str(c.key)]: v })}
              min={0}
              max={num(c.max)}
              suffix={`of ${num(c.max)}`}
            />
          ))}
        </div>
        <Field
          label="A comment (optional)"
          area
          rows={3}
          value={note}
          onChange={setNote}
          max={2000}
        />
      </FormCard>
      <Section title="Feedback I received">
        <Loaded q={got}>
          {() => (
            <ItemList
              rows={received}
              empty="Nobody has reviewed you yet."
              title={(r2) => str(r2.reviewer ?? r2.from ?? "A peer")}
              body={(r2) => (
                <>
                  {str(r2.comment) && <p>{str(r2.comment)}</p>}
                  <FactList data={rec(r2.scores)} />
                </>
              )}
              meta={(r2) => [
                { k: "Total", v: r2.total !== undefined ? String(num(r2.total)) : "" },
                { k: "When", v: when(str(r2.createdAt)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function PeerFeedbackPanel({ courseId }: { courseId: string }) {
  const q = useGet<unknown>(`${B}/courses/${courseId}/peer-rubrics`, [courseId]);
  const rows = asArr<Rec>(q.data);
  const [sel, setSel] = useState("");
  const cur = rows.find((r) => str(r.id) === sel);
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() =>
          rows.length ? (
            <Select
              label="Peer review"
              value={sel}
              onChange={setSel}
              options={rows.map((r) => ({ id: str(r.id), label: str(r.title) }))}
              none="Choose a peer review"
            />
          ) : (
            <p className="text-sm text-ink/60">
              Your trainer has not set up a peer review in this course.
            </p>
          )
        }
      </Loaded>
      {cur && <PeerRubric key={sel} r={cur} />}
    </div>
  );
}

/* ---------- group assignments ---------- */

export function GroupWorkPanel() {
  const q = useGet<unknown>(`${B}/group-assignments/mine`);
  const rows = asArr<Rec>(rec(q.data).assignments ?? q.data);
  const [open, setOpen] = useState("");
  const [text, setText] = useState("");
  const act = useAction(q.reload);
  const key = (r: Rec) =>
    `${str(r.groupId ?? rec(r.group).id)}|${str(r.assignmentId ?? rec(r.assignment).id ?? r.id)}`;
  const cur = rows.find((r) => key(r) === open);
  const [gid, aid] = open.split("|");
  const status = useGet<unknown>(cur ? `${B}/groups/${gid}/assignment-status` : null, [open]);
  return (
    <div className="space-y-4">
      <Section
        title="Group assignments I am part of"
        note="One answer is sent for the whole group. Anyone in the group can send it, so agree first."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have no group assignments."
              title={(r) => str(r.assignmentTitle ?? r.title ?? rec(r.assignment).title)}
              status={(r) => (r.submitted === true ? "sent" : "to do")}
              meta={(r) => [
                { k: "Group", v: str(r.groupName ?? rec(r.group).name) },
                { k: "Due", v: r.dueAt ? when(str(r.dueAt)) : "" },
              ]}
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  onClick={() => {
                    setOpen(key(r) === open ? "" : key(r));
                    setText("");
                  }}
                >
                  {open === key(r) ? "Close" : "Open"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
      {cur && (
        <>
          <Section title="Where it stands">
            <Loaded q={status}>{(s) => <ResultView data={s} caption="Group status" />}</Loaded>
          </Section>
          <FormCard
            title="Send the group's answer"
            note="Sending replaces the group's earlier answer, if any."
            submit="Send for the group"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!text.trim()}
            onSubmit={async () => {
              if (
                await act.run(
                  `${B}/groups/${gid}/assignments/${aid}/submit`,
                  "POST",
                  { textAnswer: text },
                  "Answer sent for the group.",
                )
              )
                setText("");
            }}
          >
            <Field
              label="The group's answer"
              area
              rows={10}
              value={text}
              onChange={setText}
              max={50000}
              hint={`${text.length}/50000 characters`}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

/* ---------- harassment report ---------- */

const H_CATS = ["harassment", "hate", "threat", "abuse", "privacy", "other"];
export function HarassmentPanel({ courseId }: { courseId: string }) {
  const dir = useDirectory();
  const mine = useGet<unknown>(`${B}/harassment/mine`);
  const [who, setWho] = useState("");
  const [cat, setCat] = useState("");
  const [detail, setDetail] = useState("");
  const [anon, setAnon] = useState(false);
  const act = useAction(mine.reload);
  const rows = asArr<Rec>(mine.data);
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="If you are in danger, tell a person now">
        This form is read by trained staff, usually within a day. For anything urgent, contact the
        college's safeguarding officer or security directly.
      </Banner>
      <FormCard
        title="Report harassment or abuse"
        note="Only the staff who handle it will see this. The person you report is not told who reported unless you choose to be named."
        submit="Send the report"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!who || !cat || detail.trim().length < 10}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/harassment`,
              "POST",
              {
                ...(courseId ? { courseId } : {}),
                againstUserId: who,
                category: cat,
                detail: detail.trim(),
                anonymous: anon,
              },
              "Your report was received.",
            )
          ) {
            setWho("");
            setCat("");
            setDetail("");
          }
        }}
      >
        <PersonPicker
          labelText="Who is it about"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
        />
        <Select
          label="What kind of behaviour"
          value={cat}
          onChange={setCat}
          options={H_CATS.map((c) => ({ id: c, label: words(c) }))}
          none="Choose one"
        />
        <Field
          label="What happened"
          area
          rows={6}
          value={detail}
          onChange={setDetail}
          max={4000}
          hint="Say when, where and what was said or done. At least 10 characters."
        />
        <Check
          label="Keep my name from the person I am reporting"
          checked={anon}
          onChange={setAnon}
        />
      </FormCard>
      <Section title="My reports">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have not made a harassment report."
              title={(r) => `${words(str(r.category))} · ${when(str(r.createdAt))}`}
              status={(r) => str(r.status)}
              meta={(r) => [{ k: "Outcome", v: str(r.resolution) }]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}
