// A56 — the learner's portfolio studio: how complete the portfolio is for each course, sections laid out from the course template,
// tags and outcome evidence, who can see what, sharing with a reviewer, archiving and a download of the whole thing.
// Real routes (under /registry-port41): GET /completion/:courseId, GET /sections, POST /sections, POST /sections/:id/items, POST /sections/:id/items/remove, POST /sections/:id/delete,
// GET /templates/course/:courseId, POST /templates/apply, GET /export?format=pdf|xlsx|json. Items come from GET /me/portfolio (the existing portfolio page adds and edits them).
// Replaces generated forms for PORT002 sections, PORT006 tags, PORT007 outcome mapping, PORT008 versions, PORT013 visibility, PORT014 export,
// PORT015 reviewer sharing, PORT017 completion, PORT018 templates, PORT019 archiving and PORT020 the access log.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import {
  OutcomesPanel,
  TagsPanel,
  VersionsPanel,
  type PortfolioItemLite,
} from "../../components/portal/PortfolioEvidence";
import {
  AccessLogPanel,
  ArchivePanel,
  SharesPanel,
  VisibilityPanel,
} from "../../components/portal/PortfolioSharing";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Chip,
  CourseSelect,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  SubHead,
  TwoStep,
  downloadFrom,
  plural,
  useMyCourseOptions,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-port41";
type Item = PortfolioItemLite & { description?: string | null; addedAt?: string };
type Completion = {
  course: string;
  sections: { title: string; have: number; need: number; approved: number; done: boolean }[];
  sectionsDonePct: number;
  approvedPct: number;
  outcomesCoveredPct: number | null;
  overallPct: number;
  missing: string[];
};
type Section = {
  id: string;
  courseId: string;
  course: string;
  title: string;
  items: PortfolioItemLite[];
};
type Template = {
  id: string | null;
  name: string;
  sections: { title: string; minItems: number; description?: string }[];
};

const TABS = [
  { id: "overview", label: "How complete" },
  { id: "sections", label: "Sections" },
  { id: "evidence", label: "Tags & outcomes" },
  { id: "history", label: "Version history" },
  { id: "privacy", label: "Who can see it" },
  { id: "share", label: "Share" },
  { id: "keep", label: "Archive & log" },
  { id: "export", label: "Download" },
];

/* ---------- how complete ---------- */
function CompletionView({ courseId }: { courseId: string }) {
  const q = useGet<Completion>(`${B}/completion/${courseId}`, [courseId]);
  return (
    <Loaded q={q}>
      {(c) => (
        <div className="space-y-4">
          <FigureRow>
            <Figure
              label="Overall"
              value={`${c.overallPct}%`}
              tone={c.overallPct >= 100 ? "ok" : c.overallPct < 40 ? "warn" : undefined}
            />
            <Figure label="Sections filled" value={`${c.sectionsDonePct}%`} />
            <Figure label="Approved by a reviewer" value={`${c.approvedPct}%`} />
            <Figure
              label="Outcomes proved"
              value={c.outcomesCoveredPct === null ? "—" : `${c.outcomesCoveredPct}%`}
            />
          </FigureRow>
          <Meter
            value={c.overallPct}
            max={100}
            label={`Portfolio for ${c.course} is ${c.overallPct}% complete`}
            tone={c.overallPct >= 100 ? "ok" : "warn"}
          />
          <ul className="space-y-2">
            {c.sections.map((s) => (
              <li key={s.title} className="border border-line bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{s.title}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-ink/60">
                      {s.have} of {s.need} items · {s.approved} approved
                    </span>
                    <Badge tone={s.done ? "ok" : "warn"}>
                      {s.done ? "Enough items" : "More needed"}
                    </Badge>
                  </span>
                </div>
                <div className="mt-2">
                  <Meter
                    value={s.have}
                    max={Math.max(1, s.need)}
                    label={`${s.title}: ${s.have} of ${s.need}`}
                    tone={s.done ? "ok" : "warn"}
                  />
                </div>
              </li>
            ))}
          </ul>
          {c.missing.length > 0 && (
            <Card title="To finish" tone="warn">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {c.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink/60">
                Add evidence on the{" "}
                <Link className="underline" to="/student/portfolio">
                  portfolio page
                </Link>
                , then place it in a section here.
              </p>
            </Card>
          )}
        </div>
      )}
    </Loaded>
  );
}

/* ---------- sections ---------- */
function SectionCard({
  s,
  items,
  onChanged,
}: {
  s: Section;
  items: Item[];
  onChanged: () => void;
}) {
  const act = useAction(onChanged);
  const [pick, setPick] = useState("");
  const placed = new Set(s.items.map((i) => i.id));
  const spare = items.filter((i) => !placed.has(i.id));
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{s.title}</h4>
        <TwoStep
          danger
          label="Delete section"
          sure="Yes, delete"
          onYes={() =>
            void act.run(
              `${B}/sections/${s.id}/delete`,
              "POST",
              undefined,
              "Section deleted. Your items are not deleted.",
            )
          }
        />
      </div>
      {s.items.length === 0 ? (
        <p className="mt-2 text-sm text-ink/60">Nothing here yet.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {s.items.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1 text-sm"
            >
              <span>
                {i.title}{" "}
                {i.category && <span className="text-xs text-ink/50">· {i.category}</span>}
              </span>
              <span className="flex items-center gap-3">
                <StatusPill status={i.reviewStatus} />
                <button
                  type="button"
                  className="text-xs text-navy underline"
                  onClick={() =>
                    act.run(
                      `${B}/sections/${s.id}/items/remove`,
                      "POST",
                      { itemId: i.id },
                      "Taken out of the section.",
                    )
                  }
                >
                  Take out
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              `${B}/sections/${s.id}/items`,
              "POST",
              { itemId: pick },
              "Placed in the section.",
            )
          )
            setPick("");
        }}
      >
        <div className="min-w-[14rem] flex-1">
          <Pick
            label="Place an item here"
            value={pick}
            onChange={setPick}
            options={spare.map((i) => ({ id: i.id, label: i.title }))}
            none={spare.length ? "Choose an item…" : "All your items are already here"}
          />
        </div>
        <button className="btn-secondary disabled:opacity-50" disabled={!pick || act.busy}>
          Place
        </button>
      </form>
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

function Sections({ courseId, items }: { courseId: string; items: Item[] }) {
  const secs = useGet<Section[]>(`${B}/sections?courseId=${courseId}`, [courseId]);
  const tpl = useGet<Template>(`${B}/templates/course/${courseId}`, [courseId]);
  const act = useAction(secs.reload);
  const [title, setTitle] = useState("");
  return (
    <div className="space-y-4">
      <Card title={tpl.data ? `Course template: ${tpl.data.name}` : "Course template"}>
        <Loaded q={tpl}>
          {(t) => (
            <div className="space-y-2 text-sm">
              <ul className="grid gap-1 sm:grid-cols-2">
                {t.sections.map((s) => (
                  <li key={s.title} className="border border-line p-2">
                    <span className="font-medium">{s.title}</span>{" "}
                    <span className="text-xs text-ink/60">
                      · at least {plural(s.minItems, "item")}
                    </span>
                    {s.description && <p className="text-xs text-ink/70">{s.description}</p>}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn-secondary disabled:opacity-50"
                disabled={act.busy}
                onClick={() =>
                  act.run(
                    `${B}/templates/apply`,
                    "POST",
                    { courseId },
                    "Sections made from the template. Ones you already have were kept.",
                  )
                }
              >
                Make my sections from this template
              </button>
            </div>
          )}
        </Loaded>
      </Card>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              `${B}/sections`,
              "POST",
              { courseId, title: title.trim() },
              "Section added.",
            )
          )
            setTitle("");
        }}
      >
        <div className="min-w-[16rem] flex-1">
          <label className="block text-sm font-medium" htmlFor="newsec">
            Add your own section
          </label>
          <input
            id="newsec"
            className="input mt-1 w-full"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="For example, Site visit photos"
          />
        </div>
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || title.trim().length < 2}
        >
          Add section
        </button>
      </form>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={secs}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No sections for this course yet"
              hint="Use the template above to lay out your portfolio in one step."
            />
          ) : (
            <ul className="space-y-3">
              {rows.map((s) => (
                <SectionCard key={s.id} s={s} items={items} onChanged={secs.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- download ---------- */
function Download({ count }: { count: number }) {
  const [fmt, setFmt] = useState("pdf");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const go = async () => {
    setBusy(true);
    setErr("");
    setDone("");
    try {
      await downloadFrom(`${B}/export?format=${fmt}`, `portfolio.${fmt}`);
      setDone("Your download has started.");
    } catch (e) {
      setErr((e as Error).message || "The download failed.");
    } finally {
      setBusy(false);
    }
  };
  const FORMATS = [
    { id: "pdf", label: "PDF", hint: "A document to print or send." },
    {
      id: "xlsx",
      label: "Spreadsheet",
      hint: "One row per item, with tags, outcomes and feedback counts.",
    },
    { id: "json", label: "Raw data", hint: "For moving your portfolio to another system." },
  ];
  return (
    <div className="max-w-2xl space-y-3">
      <p className="text-sm text-ink/70">
        Download everything in your portfolio ({plural(count, "item")}). Your own download is
        private: it is recorded, but not shown to others.
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        {FORMATS.map((f) => (
          <label
            key={f.id}
            className={`cursor-pointer border p-3 text-sm ${fmt === f.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
          >
            <input
              type="radio"
              className="sr-only"
              name="fmt"
              checked={fmt === f.id}
              onChange={() => setFmt(f.id)}
            />
            <span className="block font-medium">{f.label}</span>
            <span className="text-xs text-ink/60">{f.hint}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        className="btn-primary disabled:opacity-50"
        disabled={busy || count === 0}
        onClick={go}
      >
        {busy ? "Preparing…" : "Download"}
      </button>
      <Notice msg={done} err={err} />
    </div>
  );
}

/* ---------- overview of items ---------- */
function ItemsGlance({ items }: { items: Item[] }) {
  const by = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((i) =>
      m.set(i.reviewStatus ?? "draft", (m.get(i.reviewStatus ?? "draft") ?? 0) + 1),
    );
    return Array.from(m.entries());
  }, [items]);
  return (
    <Card title="Your items at a glance">
      <div className="flex flex-wrap gap-2">
        {by.length ? (
          by.map(([k, n]) => (
            <Chip key={k} count={n}>
              {k.replace(/_/g, " ")}
            </Chip>
          ))
        ) : (
          <span className="text-sm text-ink/60">No items yet.</span>
        )}
      </div>
      <p className="mt-2 text-xs text-ink/60">
        Add and edit items on the{" "}
        <Link className="underline" to="/student/portfolio">
          portfolio page
        </Link>
        .
      </p>
    </Card>
  );
}

export default function StudentPortfolioStudio() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("overview");
  const [courseId, setCourseId] = useState("");
  const { options } = useMyCourseOptions();
  const itemsQ = useGet<Item[]>("/me/portfolio");
  const items = itemsQ.data ?? [];
  const perCourse = tab === "overview" || tab === "sections";
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Portfolio studio</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Turn your collected evidence into a finished portfolio: lay it out in sections, prove each
        outcome, choose who sees it and share it with a reviewer.
      </p>
      <div className="mt-4">
        <PortalSection title="Portfolio">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Portfolio studio sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {perCourse && (
                <div className="max-w-sm">
                  <SubHead title="Which course?" />
                  <CourseSelect options={options} value={courseId} onChange={setCourseId} />
                </div>
              )}
              {tab === "overview" && (
                <>
                  {<ItemsGlance items={items} />}
                  {courseId ? (
                    <CompletionView key={courseId} courseId={courseId} />
                  ) : (
                    <EmptyState title="Choose a course" />
                  )}
                </>
              )}
              {tab === "sections" &&
                (courseId ? (
                  <Sections key={courseId} courseId={courseId} items={items} />
                ) : (
                  <EmptyState title="Choose a course" />
                ))}
              {tab === "evidence" && (
                <div className="space-y-6">
                  <div>
                    <SubHead title="Tags" hint="Short words that help you find evidence later." />
                    <div className="mt-2">
                      <TagsPanel items={items} />
                    </div>
                  </div>
                  <div>
                    <SubHead
                      title="Unit outcomes"
                      hint="Show which outcomes your portfolio proves."
                    />
                    <div className="mt-2">
                      <OutcomesPanel items={items} />
                    </div>
                  </div>
                </div>
              )}
              {tab === "history" && <VersionsPanel items={items} />}
              {tab === "privacy" && <VisibilityPanel />}
              {tab === "share" && <SharesPanel items={items} />}
              {tab === "keep" && (
                <div className="space-y-6">
                  <div>
                    <SubHead title="Archive a finished course" />
                    <div className="mt-2">
                      <ArchivePanel />
                    </div>
                  </div>
                  <div>
                    <SubHead title="Who has looked at my portfolio" />
                    <div className="mt-2">
                      <AccessLogPanel items={items} />
                    </div>
                  </div>
                </div>
              )}
              {tab === "export" && <Download count={items.length} />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="portfolio" />
    </PortalShell>
  );
}
