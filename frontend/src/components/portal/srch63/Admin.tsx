// A63 SRCH — looking after search itself: what is indexed, what ranks first, which words mean the same, what people cannot find, and whether it is healthy.
// Real routes (under /registry-srch41): GET /index/stats, GET /index/drift, POST /index/rebuild, POST /index/reconcile, POST /index/touch, GET|POST /relevance, POST /relevance/reset,
// POST /relevance/preview, GET|POST /synonyms, POST /synonyms/:id/retire, GET /analytics, GET /zero-results, GET /health, POST /health/probe, GET /privacy/self-test, POST /ai/attribute.
import { useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, RowGrid, Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { Q } from "./srchRoutes";

const KINDS = [
  { id: "course", label: "Courses" },
  { id: "lesson", label: "Lessons" },
  { id: "assignment", label: "Assignments" },
  { id: "discussion", label: "Discussions" },
  { id: "glossary", label: "Glossary" },
  { id: "library", label: "Library" },
];

/* ---------- the index ---------- */

export function IndexPanel() {
  const [n, setN] = useState(0);
  const stats = useGet<unknown>(Q.indexStats, [n]);
  const drift = useGet<unknown>(Q.drift, [n]);
  const [picked, setPicked] = useState<string[]>([]);
  const act = useResult<unknown>();
  const touch = useAction(() => setN((x) => x + 1));
  const [tKind, setTKind] = useState("course");
  const [tRef, setTRef] = useState("");
  const s = rec(stats.data);
  const byKind = asArr<Rec>(s.byKind ?? s.kinds);
  const stale = num(rec(drift.data).stale ?? rec(drift.data).count ?? drift.data);
  const toggle = (k: string) =>
    setPicked((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]));
  const body = picked.length ? { kinds: picked } : {};
  return (
    <div className="space-y-4">
      <Banner>
        The index is the list search reads from. If it is out of date, new things cannot be found.
      </Banner>
      <Section title="What is indexed">
        <Loaded q={stats}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Things indexed" value={num(s.total ?? s.documents)} />
                <Stat label="Out of date" value={stale} tone={stale > 0 ? "warn" : "ok"} />
                <Stat
                  label="Last full rebuild"
                  value={s.rebuiltAt ? when(str(s.rebuiltAt)) : "—"}
                />
              </Stats>
              {byKind.length > 0 && <AutoTable rows={byKind} caption="Indexed by kind" max={8} />}
              <FactList data={s} skip={["byKind", "kinds", "total", "documents", "rebuiltAt"]} />
            </div>
          )}
        </Loaded>
      </Section>
      <Section
        title="Bring the index up to date"
        note="Catch up only fixes what changed since last time. Rebuild throws everything away and starts again, which can take a while."
      >
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Only these kinds (none ticked means all)</legend>
          <div className="flex flex-wrap gap-3">
            {KINDS.map((k) => (
              <Check
                key={k.id}
                label={k.label}
                checked={picked.includes(k.id)}
                onChange={() => toggle(k.id)}
              />
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Go
            busy={act.busy}
            onClick={async () => {
              if (await act.run(Q.reconcile, "POST", body)) setN((x) => x + 1);
            }}
          >
            Catch up
          </Go>
          <TwoStep
            label="Rebuild from scratch"
            sure="Yes, rebuild"
            onYes={async () => {
              if (await act.run(Q.rebuild, "POST", body)) setN((x) => x + 1);
            }}
          />
        </div>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.data !== null && <ResultView data={act.data} />}
      </Section>
      <FormCard
        title="Re-index one thing"
        note="Use this after fixing something by hand, so search sees the change at once."
        submit="Re-index it"
        busy={touch.busy}
        msg={touch.msg}
        err={touch.err}
        disabled={!tRef.trim()}
        onSubmit={async () => {
          await touch.run(Q.touch, "POST", { kind: tKind, refId: tRef.trim() }, "Done.");
        }}
      >
        {!tRef.trim() && (
          <p className="text-xs text-ink/60">Save is off until you type the thing's number.</p>
        )}
        <Select label="Kind" value={tKind} onChange={setTKind} options={KINDS} />
        <Field label="Its number" value={tRef} onChange={setTRef} max={60} />
      </FormCard>
    </div>
  );
}

/* ---------- what ranks first ---------- */

type Weights = { weight: string; titleBoost: string; recencyDays: string };

export function RelevancePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(Q.relevance, [n]);
  const [kind, setKind] = useState("course");
  const [w, setW] = useState<Weights>({ weight: "1", titleBoost: "2", recencyDays: "0" });
  const [probe, setProbe] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const prev = useResult<unknown>();
  const cur = rec(rec(q.data).settings ?? rec(q.data).weights ?? q.data);
  const rows: Rec[] = Object.entries(cur).map(([k, v]) => ({ kind: k, ...rec(v) }));
  const wt = real(w.weight);
  const tb = real(w.titleBoost);
  const rd = whole(w.recencyDays);
  const problem =
    wt === null || wt < 0 || wt > 10
      ? "Weight is 0 to 10."
      : tb === null || tb < 0 || tb > 10
        ? "Title boost is 0 to 10."
        : rd === null || rd < 0 || rd > 3650
          ? "Recency is 0 to 3650 days."
          : "";
  const body = { kind, weight: wt, titleBoost: tb, recencyDays: rd };
  return (
    <div className="space-y-4">
      <Banner>
        Each kind of thing has a weight (how high it ranks), a title boost (how much a match in the
        title counts) and a recency window (newer things rank higher inside it).
      </Banner>
      <Section title="What search does now">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Standard settings apply."
              title={(r) => words(str(r.kind))}
              meta={(r) => [
                { k: "Weight", v: String(num(r.weight)) },
                { k: "Title boost", v: String(num(r.titleBoost)) },
                { k: "Newer is better for", v: `${num(r.recencyDays)} days` },
              ]}
              actions={(r) => (
                <>
                  <Go
                    quiet
                    onClick={() => {
                      setKind(str(r.kind));
                      setW({
                        weight: String(num(r.weight)),
                        titleBoost: String(num(r.titleBoost)),
                        recencyDays: String(num(r.recencyDays)),
                      });
                    }}
                  >
                    Edit
                  </Go>
                  <TwoStep
                    label="Back to standard"
                    sure="Yes, reset"
                    onYes={() =>
                      void act.run(
                        Q.resetRelevance,
                        "POST",
                        { kind: str(r.kind) },
                        "Back to standard.",
                      )
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Change how a kind ranks"
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(Q.setRelevance, "POST", body, "Saved.");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Select label="Kind" value={kind} onChange={setKind} options={KINDS} />
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Weight"
            value={w.weight}
            onChange={(v) => setW({ ...w, weight: v })}
            min={0}
            max={10}
            step={0.1}
          />
          <NumBox
            label="Title boost"
            value={w.titleBoost}
            onChange={(v) => setW({ ...w, titleBoost: v })}
            min={0}
            max={10}
            step={0.1}
          />
          <NumBox
            label="Newer is better for"
            value={w.recencyDays}
            onChange={(v) => setW({ ...w, recencyDays: v })}
            min={0}
            max={3650}
            suffix="days"
          />
        </div>
        <div className="space-y-2 border-t border-line pt-2">
          <Field
            label="Try it on a search first"
            value={probe}
            onChange={setProbe}
            max={200}
            hint="See how results would change before you save."
          />
          <Go
            quiet
            busy={prev.busy}
            disabled={!probe.trim() || !!problem}
            onClick={() =>
              void prev.run(Q.previewRelevance, "POST", {
                q: probe.trim(),
                proposed: { [kind]: { weight: wt, titleBoost: tb, recencyDays: rd } },
              })
            }
          >
            Preview
          </Go>
          {prev.err && (
            <p role="alert" className="text-sm text-red-700">
              {prev.err}
            </p>
          )}
          {prev.data !== null &&
            (resultsOf(prev.data).length ? (
              <AutoTable rows={resultsOf(prev.data)} caption="Preview" max={10} />
            ) : (
              <ResultView data={prev.data} />
            ))}
        </div>
      </FormCard>
    </div>
  );
}

const resultsOf = (d: unknown): Rec[] => {
  const o = rec(d);
  return asArr<Rec>(o.after ?? o.proposed ?? o.results ?? o.rows);
};

/* ---------- words that mean the same ---------- */

export function SynonymsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(Q.synonyms, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [terms, setTerms] = useState<string[]>(["", ""]);
  const [note, setNote] = useState("");
  const rows = asArr<Rec>(rec(q.data).groups ?? rec(q.data).synonyms ?? q.data);
  const filled = terms.map((t) => t.trim()).filter(Boolean);
  const problem =
    filled.length < 2
      ? "Add at least two words that mean the same."
      : new Set(filled.map((t) => t.toLowerCase())).size < filled.length
        ? "A word is repeated."
        : "";
  return (
    <div className="space-y-4">
      <Section
        title="Words that count as the same"
        note="Someone who types “fees” also finds “tuition” if you list them together."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No groups yet."
              title={(r) => asArr<string>(r.terms).join(" = ")}
              status={(r) => (r.active === false || r.retiredAt ? "retired" : "on")}
              meta={(r) => [
                { k: "Note", v: str(r.note) },
                { k: "Added", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
              ]}
              actions={(r) =>
                r.active === false || r.retiredAt ? null : (
                  <TwoStep
                    danger
                    label="Retire"
                    sure="Yes, retire this group"
                    onYes={() => void act.run(Q.retire(str(r.id)), "POST", undefined, "Retired.")}
                  />
                )
              }
            />
          )}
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
      <FormCard
        title="Add a group"
        submit="Add it"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              Q.addSynonyms,
              "POST",
              { terms: filled, ...(note.trim() ? { note: note.trim() } : {}) },
              "Added.",
            )
          ) {
            setTerms(["", ""]);
            setNote("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Add is off because: {problem}</p>}
        <LineList
          label="Words that mean the same"
          items={terms}
          onChange={setTerms}
          max={12}
          placeholder="fees"
          addLabel="Add another word"
        />
        <Field label="Note (optional)" value={note} onChange={setNote} max={200} />
      </FormCard>
    </div>
  );
}

/* ---------- what people look for and cannot find ---------- */

export function GapsPanel() {
  const [days, setDays] = useState("30");
  const an = useGet<unknown>(`${Q.analytics}?days=${whole(days) ?? 30}`, [days]);
  const zero = useGet<unknown>(`${Q.zero}?days=${whole(days) ?? 30}`, [days]);
  const [err, setErr] = useState("");
  const a = rec(an.data);
  const top = asArr<Rec>(a.topQueries ?? a.top);
  const zr = asArr<Rec>(rec(zero.data).queries ?? rec(zero.data).rows ?? zero.data);
  return (
    <div className="space-y-4">
      <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
      <Section title="How search is used">
        <Loaded q={an}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Searches" value={num(a.searches ?? a.total)} />
                <Stat
                  label="Found something"
                  value={a.successPct !== undefined ? `${Math.round(num(a.successPct))}%` : "—"}
                  tone={num(a.successPct) && num(a.successPct) < 80 ? "warn" : "ok"}
                />
                <Stat
                  label="Found nothing"
                  value={num(a.zeroResults)}
                  tone={num(a.zeroResults) ? "warn" : "ok"}
                />
                <Stat label="People searching" value={num(a.users ?? a.uniqueUsers)} />
              </Stats>
              {a.successPct !== undefined && (
                <Meter
                  value={Math.round(num(a.successPct))}
                  label="Searches that found something"
                  tone={num(a.successPct) < 70 ? "danger" : num(a.successPct) < 90 ? "warn" : "ok"}
                />
              )}
              {top.length > 0 && <AutoTable rows={top} caption="Most common searches" max={12} />}
              <FactList
                data={a}
                skip={[
                  "topQueries",
                  "top",
                  "searches",
                  "total",
                  "successPct",
                  "zeroResults",
                  "users",
                  "uniqueUsers",
                ]}
              />
            </div>
          )}
        </Loaded>
      </Section>
      <Section
        title="Searches that found nothing"
        note="These are the gaps. Add a synonym, a glossary word or the missing content."
        action={
          <Go
            quiet
            onClick={() =>
              void downloadFrom(
                `${Q.zero}?days=${whole(days) ?? 30}&format=csv`,
                "searches-with-no-results.csv",
              ).catch((e) => setErr((e as Error).message))
            }
          >
            Download
          </Go>
        }
      >
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        <Loaded q={zero}>
          {() =>
            zr.length ? (
              <AutoTable rows={zr} caption="Searches with no results" max={20} />
            ) : (
              <Banner tone="ok">Every search found something.</Banner>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- is it healthy, is it private ---------- */

export function HealthPanel() {
  const [n, setN] = useState(0);
  const h = useGet<unknown>(`${Q.health}?n=48`, [n]);
  const probe = useResult<unknown>();
  const test = useResult<unknown>();
  const rows = asArr<Rec>(rec(h.data).checks ?? rec(h.data).history ?? h.data);
  const t = rec(test.data);
  const leaks = asArr<unknown>(t.leaks ?? t.problems ?? t.failures);
  return (
    <div className="space-y-4">
      <Section
        title="Is search working?"
        action={
          <Go
            busy={probe.busy}
            onClick={async () => {
              if (await probe.run(Q.probe, "POST")) setN((x) => x + 1);
            }}
          >
            Check now
          </Go>
        }
      >
        {probe.err && (
          <p role="alert" className="text-sm text-red-700">
            {probe.err}
          </p>
        )}
        {probe.data !== null && <ResultView data={probe.data} />}
        <Loaded q={h}>
          {() =>
            rows.length ? (
              <AutoTable rows={rows} caption="Recent checks" max={15} />
            ) : (
              <p className="text-sm text-ink/60">No checks yet.</p>
            )
          }
        </Loaded>
      </Section>
      <Section
        title="Does search keep private things private?"
        note="Searches as you and checks that nothing you should not see appears in the results."
      >
        <Go busy={test.busy} onClick={() => void test.run(Q.selfTest)}>
          Run the privacy test
        </Go>
        {test.err && (
          <p role="alert" className="text-sm text-red-700">
            {test.err}
          </p>
        )}
        {test.data !== null && (
          <>
            <Banner tone={leaks.length || t.passed === false ? "danger" : "ok"}>
              {leaks.length || t.passed === false
                ? "Something that should be hidden appeared in the results."
                : "Nothing private appeared."}
            </Banner>
            <ResultView data={t} />
          </>
        )}
      </Section>
    </div>
  );
}

/* ---------- AI answers that name their sources ---------- */

type Ref = { kind: string; refId: string; title: string };

export function AttributionPanel() {
  const [answer, setAnswer] = useState("");
  const [refs, setRefs] = useState<Ref[]>([{ kind: "", refId: "", title: "" }]);
  const r = useResult<unknown>();
  const used = refs.filter((x) => x.title.trim() || x.refId.trim());
  const problem =
    answer.trim().length < 10
      ? "Paste the answer first."
      : used.length === 0
        ? "Add at least one source."
        : "";
  return (
    <Section
      title="Name the sources of an AI answer"
      note="Matches an answer to the course pages it rests on, so learners can open the originals."
    >
      <Field label="The answer" value={answer} onChange={setAnswer} area rows={5} max={6000} />
      <RowGrid
        label="Sources it used"
        rows={refs as unknown as Record<string, string>[]}
        onChange={(v) => setRefs(v as unknown as Ref[])}
        columns={[
          { key: "kind", head: "Kind", placeholder: "lesson" },
          { key: "refId", head: "Number", placeholder: "abc123" },
          { key: "title", head: "Title", placeholder: "Unit 3, lesson 2" },
        ]}
        blank={{ kind: "", refId: "", title: "" }}
        addLabel="Add a source"
        max={12}
      />
      {problem && <p className="text-xs text-ink/60">The button is off because: {problem}</p>}
      <Go
        busy={r.busy}
        disabled={!!problem}
        onClick={() =>
          void r.run(Q.attribute, "POST", {
            answer: answer.trim(),
            references: used.map((x) => ({
              ...(x.kind.trim() ? { kind: x.kind.trim() } : {}),
              ...(x.refId.trim() ? { refId: x.refId.trim() } : {}),
              ...(x.title.trim() ? { title: x.title.trim() } : {}),
            })),
          })
        }
      >
        Match them
      </Go>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && <ResultView data={r.data} />}
    </Section>
  );
}
