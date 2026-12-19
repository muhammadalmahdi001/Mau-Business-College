// A63 INT — designing assessments that are fair: what is declared, how real the work is, how often a question has been seen, and who has read the policies.
// Real routes (under /registry-int45): GET /courses/:id/ai-declaration/coverage, GET /courses/:id/permitted-resources/coverage, GET /courses/:id/authenticity-measures,
// GET /questions/:id/exposure, GET /policies, GET /policies/:id/coverage, GET /policies/:id/not-acknowledged, GET /policies-viewed/mine, GET /policies-viewed/recent.
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Field, Meter } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { Select } from "../ui60";
import { AutoTable, Choose1, FactList, useCourseList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { I } from "./intRoutes";

/* ---------- course by course ---------- */

function CoverageBlock({
  title,
  note,
  path,
  ask,
}: {
  title: string;
  note: string;
  path: string;
  ask: string;
}) {
  const q = useGet<unknown>(path);
  const o = rec(q.data);
  const rows = asArr<Rec>(o.assessments ?? o.rows ?? o.items);
  const covered = num(o.covered ?? o.declared ?? o.withMeasures);
  const total = num(o.total ?? o.assessments_total ?? rows.length);
  const pct = total ? Math.round((covered / total) * 100) : 0;
  return (
    <Section title={title} note={note}>
      <Loaded q={q}>
        {() => (
          <div className="space-y-2">
            <Stats>
              <Stat label={ask} value={`${covered} of ${total}`} />
              <Stat
                label="Share"
                value={`${pct}%`}
                tone={pct < 50 ? "danger" : pct < 100 ? "warn" : "ok"}
              />
              <Stat label="Still to do" value={Math.max(0, total - covered)} />
            </Stats>
            <Meter
              value={pct}
              label={`${title}: ${pct}%`}
              tone={pct < 50 ? "danger" : pct < 100 ? "warn" : "ok"}
            />
            {rows.length > 0 ? (
              <AutoTable rows={rows} caption={title} max={15} />
            ) : (
              <FactList data={o} skip={["assessments", "rows", "items"]} />
            )}
          </div>
        )}
      </Loaded>
    </Section>
  );
}

export function CourseCoveragePanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [part, setPart] = useState("ai");
  return (
    <div className="space-y-4">
      <Banner>
        For each assessment in a course: has the lecturer said which resources and AI uses are
        allowed, and what makes the work the learner's own?
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      {courseId ? (
        <>
          <Segmented
            name="Which check"
            value={part}
            onChange={setPart}
            options={[
              { id: "ai", label: "AI use declared" },
              { id: "resources", label: "Allowed resources declared" },
              { id: "measures", label: "Measures for real work" },
            ]}
          />
          {part === "ai" && (
            <CoverageBlock
              key={`a${courseId}`}
              title="AI use declared"
              note="Assessments where the allowed level of AI help is stated."
              path={I.declarationCoverage(courseId)}
              ask="Declared"
            />
          )}
          {part === "resources" && (
            <CoverageBlock
              key={`r${courseId}`}
              title="Allowed resources declared"
              note="Assessments where open or closed book and the permitted aids are stated."
              path={I.resourceCoverage(courseId)}
              ask="Declared"
            />
          )}
          {part === "measures" && (
            <CoverageBlock
              key={`m${courseId}`}
              title="Measures that show the work is the learner's own"
              note="For example an oral follow-up, draft checkpoints or personalised data."
              path={I.measuresReport(courseId)}
              ask="With measures"
            />
          )}
        </>
      ) : (
        <p className="text-sm text-ink/60">
          Choose a course to see how complete its assessment statements are.
        </p>
      )}
    </div>
  );
}

/* ---------- how often a question has been seen ---------- */

export function ExposurePanel() {
  const [id, setId] = useState("");
  const r = useResult<unknown>();
  const o = rec(r.data);
  const seen = num(o.exposures ?? o.seen);
  const max = num(o.maxExposures);
  return (
    <div className="space-y-4">
      <Banner>
        A question that too many learners have seen stops measuring anything. Check one to see how
        often it has been shown.
      </Banner>
      <Section title="Check a question">
        <Field
          label="Question number"
          value={id}
          onChange={setId}
          max={40}
          hint="Find it in the question bank, in the question's details."
        />
        <Go busy={r.busy} disabled={!id.trim()} onClick={() => void r.run(I.exposure(id.trim()))}>
          Check
        </Go>
        {!id.trim() && (
          <span className="ml-2 text-xs text-ink/60">Type a question number first.</span>
        )}
        {r.err && (
          <p role="alert" className="text-sm text-red-700">
            {r.err}
          </p>
        )}
        {r.data !== null && (
          <div className="space-y-2">
            <Stats>
              <Stat label="Times shown" value={seen} />
              <Stat label="Allowed" value={max ? `${max}` : "No limit"} />
              <Stat
                label="Status"
                value={words(str(o.status)) || (max && seen >= max ? "Over the limit" : "Fine")}
                tone={max && seen >= max ? "danger" : "ok"}
              />
            </Stats>
            {max > 0 && (
              <Meter
                value={Math.min(100, Math.round((seen / max) * 100))}
                label="Share of the allowance used"
                tone={seen >= max ? "danger" : seen >= max * 0.8 ? "warn" : "ok"}
              />
            )}
            <ResultView data={o} skip={["exposures", "seen", "maxExposures", "status"]} />
          </div>
        )}
      </Section>
    </div>
  );
}

/* ---------- who has read the policies ---------- */

type Policy = { id: string; title: string };

export function PolicyReachPanel() {
  const list = useGet<unknown>("/registry-int45/policies");
  const policies: Policy[] = asArr<Rec>(rec(list.data).policies ?? list.data).map((p) => ({
    id: str(p.id),
    title: str(p.title),
  }));
  const [id, setId] = useState("");
  const [limit, setLimit] = useState("100");
  const cover = useGet<unknown>(id ? I.policyCoverage(id) : null, [id]);
  const missing = useGet<unknown>(
    id ? `${I.policyMissing(id)}?limit=${whole(limit) ?? 100}` : null,
    [id, limit],
  );
  const recent = useGet<unknown>(`${I.recentViews}?limit=30`);
  const c = rec(cover.data);
  const pct =
    c.acknowledgedPct !== undefined
      ? num(c.acknowledgedPct)
      : num(c.total)
        ? Math.round((num(c.acknowledged) / num(c.total)) * 100)
        : 0;
  const rows = asArr<Rec>(rec(missing.data).people ?? rec(missing.data).missing ?? missing.data);
  return (
    <div className="space-y-4">
      <Section
        title="Has everyone confirmed the policy?"
        note="Pick a policy to see how many people confirmed it, and who has not."
      >
        <Loaded q={list}>
          {() => (
            <Select
              label="Policy"
              value={id}
              onChange={setId}
              none="Choose…"
              options={policies.map((p) => ({ id: p.id, label: p.title }))}
            />
          )}
        </Loaded>
        {id && (
          <Loaded q={cover}>
            {() => (
              <div className="space-y-2">
                <Stats>
                  <Stat label="Confirmed" value={num(c.acknowledged)} />
                  <Stat label="Expected" value={num(c.total)} />
                  <Stat
                    label="Share"
                    value={`${pct}%`}
                    tone={pct < 60 ? "danger" : pct < 90 ? "warn" : "ok"}
                  />
                </Stats>
                <Meter
                  value={pct}
                  label={`${pct}% have confirmed`}
                  tone={pct < 60 ? "danger" : pct < 90 ? "warn" : "ok"}
                />
                <FactList data={c} skip={["acknowledged", "total", "acknowledgedPct"]} />
              </div>
            )}
          </Loaded>
        )}
      </Section>
      {id && (
        <Section title="Who has not confirmed yet">
          <NumBox
            label="Show"
            value={limit}
            onChange={setLimit}
            min={10}
            max={500}
            suffix="people"
          />
          <Loaded q={missing}>
            {() =>
              rows.length ? (
                <AutoTable rows={rows} caption="Not confirmed" max={25} />
              ) : (
                <Banner tone="ok">Everyone has confirmed.</Banner>
              )
            }
          </Loaded>
        </Section>
      )}
      <Section title="Who has been reading policies lately">
        <Loaded q={recent}>
          {(d) => {
            const r = asArr<Rec>(rec(d).views ?? d);
            return r.length ? (
              <AutoTable rows={r} caption="Recent policy views" max={15} />
            ) : (
              <p className="text-sm text-ink/60">No views lately.</p>
            );
          }}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- my own reading ---------- */

export function MyPolicyViews() {
  const q = useGet<unknown>(I.myViews);
  const rows = asArr<Rec>(rec(q.data).views ?? q.data);
  return (
    <Section
      title="Policies I have read"
      note="Opened policies are remembered so you can find them again."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="You have not opened any policy yet."
            title={(r) => str(r.title ?? r.policyTitle ?? r.policyId)}
            meta={(r) => [
              { k: "Last opened", v: str(r.at ?? r.viewedAt) ? when(str(r.at ?? r.viewedAt)) : "" },
              { k: "Times", v: r.count ? String(num(r.count)) : "" },
            ]}
          />
        )}
      </Loaded>
    </Section>
  );
}
