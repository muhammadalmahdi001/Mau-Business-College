// A64 ASN — setting up fair marking before any script is opened: blind marking, hidden marker names, and the marking guide.
// Real routes (under /registry-assignments): GET /assignments/:id/marking-mode, PUT /assignments/:id/blind, POST /assignments/:id/blind/reveal,
// PUT /assignments/:id/anonymous-markers, GET|PUT /assignments/:id/guide.
import { useEffect, useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { TwoStep } from "../ui56";
import { Banner, Toggle, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Panel, Tally, stampOf } from "../ui59";
import { FormCard, RowGrid, State } from "../ui60";
import { Stat, Stats, Section } from "../ui62";
import { NeedAssignment, useBump, type StaffAssignment, type StaffPick } from "./asnShared";
import { A } from "./asnRoutes";

export function BlindMarkingPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Blind marking hides the learner’s name from the marker and shows a random candidate code
        instead, so the mark depends on the work and not on who wrote it. Switch it on before any
        marking starts. After everything is marked you can reveal the names.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <BlindControls key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function BlindControls({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getAssignmentsMarkingMode(a.id), [n]);
  const act = useAction(bump);
  const mode = rec(q.data);
  const blind = bool(mode.blind);
  const revealedAt = str(mode.revealedAt);
  const revealed = !!revealedAt;
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-4">
          <Tally
            items={[
              {
                k: "Marking",
                v: blind ? (revealed ? "Blind, names revealed" : "Blind") : "Names are visible",
                tone: blind && !revealed ? "ok" : "neutral",
              },
              { k: "Names revealed", v: revealed ? stampOf(revealedAt) : "Not yet" },
              { k: "Assignment", v: a.title },
            ]}
          />
          <Panel title="Blind marking">
            <Toggle
              label="Mark this assignment blind"
              on={blind}
              disabled={act.busy || revealed}
              hint={
                revealed
                  ? "Names have been revealed, so blind marking cannot be switched on again for this assignment."
                  : "If some work is already marked with names showing, the system will refuse to switch this on."
              }
              onChange={(v) =>
                void act.run(
                  A.putAssignmentsBlind(a.id),
                  "PUT",
                  { blind: v },
                  v
                    ? "Blind marking is on. Markers now see candidate codes."
                    : "Blind marking is off.",
                )
              }
            />
            {act.err && (
              <State tone="danger">
                <span role="alert">{act.err}</span>
              </State>
            )}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
          </Panel>
          {blind && !revealed && (
            <Panel
              title="Reveal the names"
              note="Do this only when every hand-in is marked. It cannot be undone, and the codes stop hiding anyone."
            >
              <TwoStep
                label="Reveal the names now"
                sure="Yes, reveal them"
                danger
                onYes={() =>
                  void act.run(
                    A.postAssignmentsBlindReveal(a.id),
                    "POST",
                    undefined,
                    "Names are now visible to markers.",
                  )
                }
              />
            </Panel>
          )}
        </div>
      )}
    </Loaded>
  );
}

export function AnonymousMarkersPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        This is the other half of anonymity: hide the <strong>marker’s</strong> name from the
        learner. Learners see their mark and comments, but not which member of staff wrote them. Use
        it when a moderator or second marker should not be identifiable.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <AnonymousControls key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function AnonymousControls({ a }: { a: StaffAssignment }) {
  // There is no route that reads this switch on its own; the marking mode record carries it when it has been set.
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getAssignmentsMarkingMode(a.id), [n]);
  const act = useAction(bump);
  const [local, setLocal] = useState<boolean | null>(null);
  const m = rec(q.data);
  const current = local ?? bool(m.anonymousMarkers ?? m.anonymous);
  return (
    <Loaded q={q}>
      {() => (
        <Panel title={`Marker names for “${a.title}”`}>
          <Toggle
            label="Hide marker names from learners"
            on={current}
            disabled={act.busy}
            hint="You can switch this back at any time. It affects how feedback is shown, not who can mark."
            onChange={async (v) => {
              const ok = await act.run(
                A.putAssignmentsAnonymousMarkers(a.id),
                "PUT",
                { anonymous: v },
                v
                  ? "Learners will no longer see who marked their work."
                  : "Learners will see who marked their work.",
              );
              if (ok) setLocal(v);
            }}
          />
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
        </Panel>
      )}
    </Loaded>
  );
}

type GuideRow = Record<string, string>;
const slug = (i: number) => `C${i + 1}`;

export function MarkingGuidePanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        A marking guide lists what earns marks, how many, and what a marker should look for. Once
        any script is marked the guide is locked, so check the totals before marking starts.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <GuideEditor key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function GuideEditor({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getAssignmentsGuide(a.id), [n]);
  const act = useAction(bump);
  const [rows, setRows] = useState<GuideRow[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (q.data === null && !q.err) return;
    const g = rec(q.data);
    const items = asArr<Rec>(g.items ?? q.data);
    setVersion(num(g.version));
    setRows(
      items.map((it, i) => ({
        id: str(it.id, slug(i)),
        text: str(it.text),
        marks: String(num(it.marks)),
        guidance: str(it.guidance),
      })),
    );
  }, [q.data, q.err]);

  const total = useMemo(() => rows.reduce((s, r) => s + (Number(r.marks) || 0), 0), [rows]);
  const ids = rows.map((r) => (r.id ?? "").trim());
  const problem = useMemo(() => {
    if (rows.length === 0) return "Add at least one line to the guide.";
    if (rows.length > 40) return "A guide can have at most 40 lines.";
    if (ids.some((i) => !/^[A-Za-z0-9_-]{1,20}$/.test(i)))
      return "Each line needs a short code of letters, digits, - or _ (up to 20).";
    if (new Set(ids).size !== ids.length) return "Two lines use the same code.";
    for (const r of rows) {
      if (!(r.text ?? "").trim()) return `Line ${r.id}: say what earns the marks.`;
      if (r.text.length > 300) return `Line ${r.id}: keep the description under 300 letters.`;
      const m = Number(r.marks);
      if (!Number.isFinite(m) || m <= 0) return `Line ${r.id}: marks must be more than 0.`;
      if (a.totalMarks && m > a.totalMarks)
        return `Line ${r.id}: marks cannot be more than the assignment’s ${a.totalMarks}.`;
      if ((r.guidance ?? "").length > 500)
        return `Line ${r.id}: marker guidance is over 500 letters.`;
    }
    if (a.totalMarks && total !== a.totalMarks)
      return `The lines add up to ${total}, but the assignment is out of ${a.totalMarks}.`;
    return "";
  }, [rows, ids, total, a.totalMarks]);

  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-4">
          <Stats>
            <Stat label="Lines" value={rows.length} />
            <Stat
              label="Marks in the guide"
              value={total}
              tone={a.totalMarks && total !== a.totalMarks ? "warn" : "ok"}
            />
            <Stat label="Assignment is out of" value={a.totalMarks || "—"} />
            <Stat label="Guide version" value={version || "new"} />
          </Stats>
          <FormCard
            title={`Marking guide for “${a.title}”`}
            submit="Save the guide"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={() =>
              act.run(
                A.putAssignmentsGuide(a.id),
                "PUT",
                {
                  items: rows.map((r) => {
                    const g = (r.guidance ?? "").trim();
                    return {
                      id: r.id.trim(),
                      text: r.text.trim(),
                      marks: Number(r.marks),
                      ...(g ? { guidance: g } : {}),
                    };
                  }),
                },
                "Guide saved.",
              )
            }
          >
            {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
            <RowGrid
              label="What earns marks"
              columns={[
                { key: "id", head: "Code", width: "w-20" },
                { key: "text", head: "What earns the marks", width: "w-1/3" },
                { key: "marks", head: "Marks", type: "number", width: "w-20" },
                { key: "guidance", head: "What the marker should look for (optional)" },
              ]}
              rows={rows}
              onChange={setRows}
              blank={{ id: slug(rows.length), text: "", marks: "", guidance: "" }}
              max={40}
              addLabel="Add a line"
            />
          </FormCard>
          <Section title="How it will look to a marker">
            {rows.length === 0 ? (
              <p className="text-sm text-ink/60">Add lines above to see the marking sheet.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r, i) => (
                  <li key={i} className="flex justify-between gap-3 border-b border-line py-1">
                    <span>
                      <strong>{r.id}</strong> {r.text}
                    </span>
                    <span>0 – {r.marks || 0}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}
    </Loaded>
  );
}
