// A63 ONB — step-by-step tutorials and guides, and the policy pages people must read and acknowledge.
// Real routes (under /registry-onb39): GET /tutorials/{course-navigation,assignment-submission,quiz-taking,live-class,library-usage,ai-assistant}, each with /stats and POST /step;
// GET /guides/{course-design,assessment-design,administrator-operations}, each with /stats and POST /step;
// GET /guidance/{academic-integrity,accessibility}, each with POST /acknowledge, GET /status and GET /coverage.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Meter } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { AutoTable } from "../ui61";
import { Section, Stat, Stats } from "../ui62";
import { GUIDANCE, type Guidance, type StepGuide } from "./onbRoutes";

type Progress = {
  stepsDone: number[];
  pct: number;
  next: number | null;
  completedAt: string | null;
};
const progressOf = (d: unknown): Progress => {
  const p = rec(rec(d).progress);
  return {
    stepsDone: asArr<number>(p.stepsDone).map(Number),
    pct: num(p.pct),
    next: p.next === null || p.next === undefined ? null : num(p.next),
    completedAt: p.completedAt ? str(p.completedAt) : null,
  };
};

/** The words of a page, kept readable: blank lines make paragraphs, nothing else is interpreted. */
function Body({ text }: { text: string }) {
  const paras = text.split(/\n{2,}/).filter((x) => x.trim());
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {paras.map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  );
}

export function StepGuidePanel({ guide, showStats }: { guide: StepGuide; showStats: boolean }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(guide.open, [n, guide.id]);
  const stats = useGet<unknown>(showStats ? guide.stats : null, [n, guide.id]);
  const act = useAction(() => setN((x) => x + 1));
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {(d) => {
          const o = rec(d);
          const steps = asArr<string>(o.steps);
          const p = progressOf(d);
          return (
            <div className="space-y-4">
              <Section title={str(o.title) || guide.title} note={str(o.summary) || guide.intro}>
                <Meter
                  value={p.pct}
                  label={p.completedAt ? `Finished ${when(p.completedAt)}` : `${p.pct}% done`}
                  tone={p.pct >= 100 ? "ok" : "warn"}
                />
                {steps.length > 0 ? (
                  <ol className="space-y-2">
                    {steps.map((s, i) => {
                      const done = p.stepsDone.includes(i);
                      const isNext = p.next === i;
                      return (
                        <li
                          key={i}
                          className={`border p-3 text-sm ${isNext ? "border-navy bg-cream/40" : "border-line bg-white"}`}
                        >
                          <label className="flex min-h-[44px] items-start gap-3">
                            <input
                              type="checkbox"
                              className="mt-1 h-5 w-5"
                              checked={done}
                              disabled={act.busy}
                              onChange={(e) =>
                                void act.run(
                                  guide.step,
                                  "POST",
                                  { index: i, done: e.target.checked },
                                  e.target.checked ? "Step ticked." : "Step unticked.",
                                )
                              }
                            />
                            <span className="min-w-0">
                              <span className="block text-xs uppercase tracking-wide text-ink/55">
                                Step {i + 1} {isNext && !done ? "· next" : ""}
                              </span>
                              <span className={done ? "text-ink/60 line-through" : ""}>{s}</span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="text-sm text-ink/60">
                    This page has no steps. Read it and carry on.
                  </p>
                )}
                {act.err && (
                  <p role="alert" className="text-sm text-red-700">
                    {act.err}
                  </p>
                )}
                {p.pct >= 100 && <Banner tone="ok">You have finished this one.</Banner>}
              </Section>
              {str(o.body) && (
                <Section title="Read more">
                  <Body text={str(o.body)} />
                </Section>
              )}
              {str(o.transcript) && (
                <details className="border border-line bg-white p-3 text-sm">
                  <summary className="min-h-[44px] cursor-pointer py-2 font-medium">
                    Text version of the video
                  </summary>
                  <Body text={str(o.transcript)} />
                </details>
              )}
            </div>
          );
        }}
      </Loaded>
      {showStats && (
        <Section
          title="How many people have done it"
          note="For staff: how many started and how many finished."
        >
          <Loaded q={stats}>
            {(d) => {
              const s = rec(d);
              return (
                <Stats>
                  <Stat label="Started" value={num(s.started)} />
                  <Stat label="Finished" value={num(s.completed)} />
                  <Stat
                    label="Finish rate"
                    value={`${num(s.completionPct)}%`}
                    tone={num(s.completionPct) < 50 ? "warn" : "ok"}
                  />
                </Stats>
              );
            }}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function GuideLibrary({ guides, showStats }: { guides: StepGuide[]; showStats: boolean }) {
  const [pick, setPick] = useState(guides[0]?.id ?? "");
  const guide = guides.find((g) => g.id === pick) ?? guides[0];
  return (
    <div className="space-y-4">
      <Segmented
        name="Which one"
        value={pick}
        onChange={setPick}
        options={guides.map((g) => ({ id: g.id, label: g.title }))}
      />
      {guide && <StepGuidePanel key={guide.id} guide={guide} showStats={showStats} />}
    </div>
  );
}

/** How far along each tutorial is, on one page, so people can see what is left. */
function TutorialTile({ guide, go }: { guide: StepGuide; go: (id: string) => void }) {
  const q = useGet<unknown>(guide.open);
  const p = progressOf(q.data);
  const steps = asArr<string>(rec(q.data).steps).length;
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <p className="font-medium">{guide.title}</p>
      <p className="text-xs text-ink/60">{guide.intro}</p>
      {q.busy && !q.data ? (
        <p className="mt-2 text-ink/60">Loading…</p>
      ) : q.err ? (
        <p className="mt-2 text-red-700">Could not load: {q.err}</p>
      ) : (
        <>
          <div className="mt-2">
            <Meter
              value={p.pct}
              label={`${guide.title}: ${p.pct}%`}
              tone={p.pct >= 100 ? "ok" : "warn"}
            />
          </div>
          <p className="mt-1 text-xs text-ink/60">
            {steps ? `${p.stepsDone.length} of ${steps} steps` : "A page to read"}
          </p>
        </>
      )}
      <Go quiet onClick={() => go(guide.id)}>
        {p.pct >= 100 ? "Read it again" : p.pct > 0 ? "Carry on" : "Start"}
      </Go>
    </li>
  );
}

export function TutorialOverview({
  guides,
  go,
}: {
  guides: StepGuide[];
  go: (id: string) => void;
}) {
  return (
    <div className="space-y-3">
      <Banner>
        Short guides that take a few minutes each. Tick a step when you have done it; your place is
        saved.
      </Banner>
      <ul className="grid gap-3 sm:grid-cols-2">
        {guides.map((g) => (
          <TutorialTile key={g.id} guide={g} go={go} />
        ))}
      </ul>
    </div>
  );
}

/* ---------- pages people must read ---------- */

export function GuidancePanel({ info, staff }: { info: Guidance; staff: boolean }) {
  const [n, setN] = useState(0);
  const page = useGet<unknown>(info.open, [n]);
  const status = useGet<unknown>(info.status, [n]);
  const cover = useGet<unknown>(staff ? info.coverage : null, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const s = rec(status.data);
  const byAud = rec(rec(cover.data).byAudience);
  const rows: Rec[] = Object.entries(byAud).map(([k, v]) => ({
    group: words(k),
    acknowledged: typeof v === "number" ? v : num(rec(v).acknowledged ?? rec(v).count),
  }));
  return (
    <div className="space-y-4">
      <Loaded q={page}>
        {(d) => {
          const o = rec(d);
          return (
            <Section title={str(o.title) || info.title} note={str(o.summary) || info.intro}>
              <Body text={str(o.body)} />
              {asArr<string>(o.steps).length > 0 && (
                <ol className="list-decimal space-y-1 pl-5 text-sm">
                  {asArr<string>(o.steps).map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              )}
              <p className="text-xs text-ink/60">
                {o.version ? `Version ${num(o.version)}` : ""}
                {o.updatedAt ? `, updated ${when(str(o.updatedAt))}` : ""}
              </p>
            </Section>
          );
        }}
      </Loaded>
      <Section title="My acknowledgement">
        <Loaded q={status}>
          {() =>
            s.acknowledged ? (
              <Banner tone="ok">
                You confirmed that you have read this{" "}
                {s.acknowledgedAt ? `on ${when(str(s.acknowledgedAt))}` : ""}.
              </Banner>
            ) : (
              <div className="space-y-2">
                <p className="text-sm">
                  When you have read the page above, confirm it here. This is recorded.
                </p>
                <Go
                  busy={act.busy}
                  onClick={() =>
                    void act.run(info.acknowledge, "POST", undefined, "Recorded. Thank you.")
                  }
                >
                  I have read and understood this
                </Go>
              </div>
            )
          }
        </Loaded>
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
      </Section>
      {staff && (
        <Section
          title="Who has acknowledged it"
          note="By group. Follow up with groups that are low."
        >
          <Loaded q={cover}>
            {(d) => (
              <div className="space-y-2">
                <Stats>
                  <Stat
                    label="Acknowledged"
                    value={num(
                      rec(d).acknowledged ?? rows.reduce((a, r) => a + num(r.acknowledged), 0),
                    )}
                  />
                </Stats>
                {rows.length > 0 && (
                  <AutoTable rows={rows} caption="Acknowledgements by group" max={12} />
                )}
              </div>
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function GuidanceLibrary({ staff }: { staff: boolean }) {
  const [pick, setPick] = useState(GUIDANCE[0].id);
  const info = GUIDANCE.find((g) => g.id === pick) ?? GUIDANCE[0];
  return (
    <div className="space-y-4">
      <Segmented
        name="Which page"
        value={pick}
        onChange={setPick}
        options={GUIDANCE.map((g) => ({ id: g.id, label: g.title }))}
      />
      <GuidancePanel key={info.id} info={info} staff={staff} />
    </div>
  );
}
