// A65 PORT — Portfolios: trainer and assessor feedback on a learner's items, presentation templates, who has viewed portfolios, work shared with a reviewer, and archived portfolios.
// Real routes (under /registry-port41): GET /learners/:id/items, GET|POST /items/:id/feedback/trainer, GET /feedback/trainer/verdicts, GET|POST /items/:id/feedback/assessor, GET /feedback/assessor/verdicts,
// GET|POST /templates, GET /templates/course/:courseId, POST /templates/apply, GET /access, GET /access/mine, GET /access/summary, GET /shares/with-me, POST /shares/open, GET /archives, GET /archives/:id, POST /archives/:id/restore.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, RowGrid, Select } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { P } from "./portRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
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
  </>
);
const verdictOpts = (d: unknown) => asArr<string>(d).map((v) => ({ id: v, label: nice(v) }));

function ItemFeedback({ item, kind }: { item: Rec; kind: "trainer" | "assessor" }) {
  const id = str(item.id);
  const [n, setN] = useState(0);
  const list = useGet<unknown>(
    kind === "trainer" ? P.getItemsFeedbackTrainer(id) : P.getItemsFeedbackAssessor(id),
    [n],
  );
  const verdicts = useGet<unknown>(
    kind === "trainer" ? P.getFeedbackTrainerVerdicts : P.getFeedbackAssessorVerdicts,
  );
  const act = useAction(() => {
    setN((x) => x + 1);
    setBody("");
  });
  const [body, setBody] = useState("");
  const [verdict, setVerdict] = useState("");
  const rows = rowsOf(list.data, "items");
  return (
    <div className="mt-2 space-y-2 rounded bg-paper p-2">
      <Status act={act} />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <p className="text-xs text-ink/65">No {kind} feedback yet.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {rows.map((f) => (
                <li key={str(f.id)} className="rounded border border-line bg-white p-2">
                  {str(f.verdict) && <StatusPill status={str(f.verdict)} />}{" "}
                  {stamp(str(f.createdAt))}
                  <br />
                  {str(f.body)}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Loaded q={verdicts}>
        {() => (
          <Select
            label="Verdict (optional)"
            value={verdict}
            onChange={setVerdict}
            options={verdictOpts(verdicts.data)}
            none="No verdict"
          />
        )}
      </Loaded>
      <Field label="Feedback" value={body} onChange={setBody} area rows={3} max={3000} />
      <Go
        busy={act.busy}
        disabled={body.trim().length < 10}
        onClick={() =>
          void act.run(
            kind === "trainer" ? P.postItemsFeedbackTrainer(id) : P.postItemsFeedbackAssessor(id),
            "POST",
            { body: body.trim(), verdict: verdict || undefined },
            "Feedback saved.",
          )
        }
      >
        Add feedback
      </Go>
      {body.trim().length < 10 && (
        <p className="text-xs text-ink/60">Saving is off until the feedback has 10+ letters.</p>
      )}
    </div>
  );
}

export function PortfolioFeedbackPanel({ kind }: { kind: "trainer" | "assessor" }) {
  const [stu, setStu] = useState<StudentRow | null>(null);
  const items = useGet<unknown>(stu ? P.getLearnersItems(stu.id) : null, [stu?.id]);
  const [open, setOpen] = useState("");
  const rows = rowsOf(items.data, "items");
  return (
    <div className="space-y-4">
      <Banner>You only see the items the learner has made visible to you.</Banner>
      <StudentFinder
        value={stu}
        onChange={(s) => {
          setStu(s);
          setOpen("");
        }}
        label="Learner"
      />
      {stu && (
        <Loaded q={items}>
          {() =>
            rows.length === 0 ? (
              <Empty>{stu.name} has no portfolio items you can see.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((it) => (
                  <li key={str(it.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(it.title)}</span>
                      <span className="text-xs">{nice(str(it.kind ?? it.type))}</span>
                    </div>
                    <p className="text-xs text-ink/65">{str(it.summary ?? it.description)}</p>
                    <Go quiet onClick={() => setOpen(open === str(it.id) ? "" : str(it.id))}>
                      {open === str(it.id)
                        ? "Close"
                        : kind === "trainer"
                          ? "Give feedback"
                          : "Give an assessor judgement"}
                    </Go>
                    {open === str(it.id) && <ItemFeedback item={it} kind={kind} />}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function PortfolioTemplatesPanel() {
  const courses = useCourseList();
  const [n, setN] = useState(0);
  const list = useGet<unknown>(P.getTemplates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [course, setCourse] = useState("");
  const [desc, setDesc] = useState("");
  const [secs, setSecs] = useState<Record<string, string>[]>([
    { title: "", minItems: "1", description: "" },
  ]);
  const [applyFor, setApplyFor] = useState("");
  const forCourse = useGet<unknown>(applyFor ? P.getTemplatesCourse(applyFor) : null, [applyFor]);
  const clean = secs.filter((s) => s.title.trim());
  const rows = rowsOf(list.data, "items", "templates");
  const problem =
    name.trim().length < 3
      ? "Name the template."
      : clean.length === 0
        ? "Add at least one section."
        : clean.some((s) => !(Number(s.minItems) >= 0))
          ? "Every section needs a number of items (0 or more)."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Templates">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No templates yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((t) => (
                  <li key={str(t.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <p className="font-medium">{str(t.name)}</p>
                    <p className="text-xs text-ink/65">{str(t.description)}</p>
                    <ul className="mt-1 list-disc pl-5 text-xs">
                      {asArr<Rec>(t.sections).map((s, i) => (
                        <li key={i}>
                          {str(s.title)} (at least {num(s.minItems)})
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Use a course’s template for my own portfolio">
        <Choose1
          label="Course"
          value={applyFor}
          onChange={setApplyFor}
          options={courses.options}
          none="Choose…"
          wide
        />
        {applyFor && (
          <Loaded q={forCourse}>
            {() => (
              <TwoStep
                label="Set up my sections from this template"
                sure="Yes, set them up"
                onYes={() =>
                  void act.run(
                    P.postTemplatesApply,
                    "POST",
                    { courseId: applyFor },
                    "Your portfolio sections are ready.",
                  )
                }
              />
            )}
          </Loaded>
        )}
      </Section>
      <FormCard
        title="New template"
        submit="Save template"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              P.postTemplates,
              "POST",
              {
                name: name.trim(),
                courseId: course || undefined,
                description: desc.trim() || undefined,
                sections: clean.map((s) => ({
                  title: s.title.trim(),
                  minItems: Number(s.minItems),
                  description: s.description.trim() || undefined,
                })),
              },
              "Template saved.",
            )
          ) {
            setName("");
            setDesc("");
            setSecs([{ title: "", minItems: "1", description: "" }]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Field label="Name" value={name} onChange={setName} max={80} />
        <Choose1
          label="For one course (optional)"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Any course"
          wide
        />
        <Field label="Description (optional)" value={desc} onChange={setDesc} max={300} />
        <RowGrid
          label="Sections"
          columns={[
            { key: "title", head: "Section" },
            { key: "minItems", head: "Items needed", type: "number", width: "7rem" },
            { key: "description", head: "What goes here" },
          ]}
          rows={secs}
          onChange={setSecs}
          blank={{ title: "", minItems: "1", description: "" }}
          max={20}
          addLabel="Add a section"
        />
      </FormCard>
    </div>
  );
}

export function PortfolioViewsPanel({ staff }: { staff: boolean }) {
  const [days, setDays] = useState("30");
  const mine = useGet<unknown>(staff ? null : P.getAccessMine);
  const all = useGet<unknown>(staff ? P.getAccess : null);
  const sum = useGet<unknown>(staff ? `${P.getAccessSummary}?days=${days}` : null, [days]);
  const rows = rowsOf(staff ? all.data : mine.data, "items", "rows", "log");
  const s = rowsOf(sum.data, "items", "summary");
  return (
    <div className="space-y-4">
      <Banner>
        {staff
          ? "Every time someone opens a learner’s portfolio it is recorded here."
          : "These are the people who opened your portfolio, and how."}
      </Banner>
      {staff && (
        <>
          <Segmented
            name="port-days"
            value={days}
            onChange={setDays}
            options={[
              { id: "7", label: "7 days" },
              { id: "30", label: "30 days" },
              { id: "90", label: "90 days" },
            ]}
          />
          <Loaded q={sum}>
            {() =>
              s.length === 0 ? null : (
                <Tally
                  items={s.slice(0, 8).map((x) => ({
                    k: `${nice(str(x.viewerRole))} via ${nice(str(x.via))}`,
                    v: num(x.count),
                  }))}
                />
              )
            }
          </Loaded>
        </>
      )}
      <Loaded q={staff ? all : mine}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nobody has viewed a portfolio.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r, i) => (
                <li key={i} className="rounded border border-line bg-white p-2">
                  {stamp(str(r.at ?? r.createdAt))} ·{" "}
                  {str(r.viewerName ?? r.viewer ?? nice(str(r.viewerRole)))} · {nice(str(r.via))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function SharedWithMePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.getSharesWithMe, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [token, setToken] = useState("");
  const rows = rowsOf(q.data, "items", "shares");
  const t = (token.trim().split("/").pop() ?? "").split("?")[0];
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Open a share link">
        <Field label="Link or code you were sent" value={token} onChange={setToken} max={400} />
        <Go
          busy={act.busy}
          disabled={t.length < 10}
          onClick={async () => {
            if (
              await act.run(P.postSharesOpen, "POST", { token: t }, "Opened. It now appears below.")
            )
              setToken("");
          }}
        >
          Open it
        </Go>
        {t.length < 10 && (
          <p className="text-xs text-ink/60">Opening is off until a link or code is pasted.</p>
        )}
      </Section>
      <Section title="Portfolios shared with me">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No one has shared a portfolio with you.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <p className="font-medium">
                      {str(r.studentName ?? r.learnerName ?? "Learner")}
                    </p>
                    <p className="text-xs text-ink/65">
                      {num(r.items)} item(s) · open until {stamp(str(r.expiresAt))}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function PortfolioArchivesPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.getArchives, [n]);
  const [open, setOpen] = useState("");
  const one = useGet<Rec>(open ? P.getArchivesById(open) : null, [open]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data, "items", "archives");
  const sections = asArr<Rec>((one.data?.snapshot as Rec | undefined)?.sections);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have no archived portfolios.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li key={str(a.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>
                      {str(a.reason, "Archived")} · {dayOnly(str(a.at))}
                    </span>
                    {str(a.restoredAt) && <StatusPill status="restored" />}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Go quiet onClick={() => setOpen(open === str(a.id) ? "" : str(a.id))}>
                      {open === str(a.id) ? "Close" : "Look inside"}
                    </Go>
                    {!str(a.restoredAt) && (
                      <TwoStep
                        label="Restore it"
                        sure="Yes, restore it"
                        onYes={() =>
                          void act.run(
                            P.postArchivesRestore(str(a.id)),
                            "POST",
                            undefined,
                            "Portfolio restored.",
                          )
                        }
                      />
                    )}
                  </div>
                  {open === str(a.id) && (
                    <Loaded q={one}>
                      {() =>
                        sections.length === 0 ? (
                          <p className="text-xs">Nothing is stored in this archive.</p>
                        ) : (
                          <ul className="mt-2 space-y-1 text-xs">
                            {sections.map((s, i) => (
                              <li key={i}>
                                {str(s.title)}: {asArr(s.items).length} item(s)
                              </li>
                            ))}
                          </ul>
                        )
                      }
                    </Loaded>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
