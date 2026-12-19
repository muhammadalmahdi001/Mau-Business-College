// A63 PERF — caching, page assets and who may call the server how often.
// Real routes (under /registry-perf39): GET|POST /cache-strategy, POST /cache-strategy/remove, GET|POST /cache-invalidation, GET /cache-invalidation/tag,
// POST /cache-invalidation/verify, POST /static-assets/probe, GET|POST /role-limits, POST /role-limits/remove.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { P } from "./perfRoutes";

const SECOND_CHOICES = [
  { id: "30", label: "30 seconds" },
  { id: "60", label: "1 minute" },
  { id: "300", label: "5 minutes" },
  { id: "900", label: "15 minutes" },
  { id: "3600", label: "1 hour" },
  { id: "21600", label: "6 hours" },
  { id: "86400", label: "1 day" },
];

const secondsText = (s: number) =>
  s < 90
    ? `${s} seconds`
    : s < 5400
      ? `${Math.round(s / 60)} minutes`
      : s < 172800
        ? `${Math.round(s / 3600)} hours`
        : `${Math.round(s / 86400)} days`;

/* ---------- how long things are remembered ---------- */

function PolicyForm({ tags, onDone }: { tags: string[]; onDone: () => void }) {
  const [tag, setTag] = useState("");
  const [custom, setCustom] = useState("");
  const [ttl, setTtl] = useState("300");
  const [exact, setExact] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  const chosen = tag === "__other" ? custom.trim() : tag;
  const seconds = exact.trim() ? whole(exact) : whole(ttl);
  const problem = !chosen
    ? "Choose what to remember."
    : seconds === null || seconds < 1
      ? "Enter how long, at least 1 second."
      : "";
  return (
    <FormCard
      title="Set how long something is remembered"
      note="The server keeps answers it has worked out for a while so it does not repeat the work. A longer time is faster but shows older data."
      submit="Save the rule"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            P.setCache,
            "POST",
            { tag: chosen, ttlSeconds: seconds, ...(note.trim() ? { note: note.trim() } : {}) },
            "Rule saved.",
          )
        ) {
          setNote("");
          setExact("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Select
        label="What to remember"
        value={tag}
        onChange={setTag}
        none="Choose…"
        options={[
          ...tags.map((t) => ({ id: t, label: words(t) })),
          { id: "__other", label: "Something else (type a name)" },
        ]}
      />
      {tag === "__other" && (
        <Field
          label="Name"
          value={custom}
          onChange={setCustom}
          max={60}
          hint="Short lower-case name, for example course-list."
        />
      )}
      <Select label="For how long" value={ttl} onChange={setTtl} options={SECOND_CHOICES} />
      <NumBox
        label="Or an exact time"
        value={exact}
        onChange={setExact}
        min={1}
        suffix="seconds"
        hint="Leave empty to use the choice above."
      />
      <Field label="Why (optional)" value={note} onChange={setNote} max={200} />
    </FormCard>
  );
}

export function CachePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.cache, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const o = rec(q.data);
  const policies = asArr<Rec>(o.policies ?? o.overrides);
  const counters = rec(o.counters ?? o.stats);
  const tagMap = rec(o.tags);
  const tags = Array.from(
    new Set([...Object.keys(tagMap), ...policies.map((p) => str(p.tag))]),
  ).filter(Boolean);
  const hits = num(counters.hits ?? o.hits);
  const misses = num(counters.misses ?? o.misses);
  const rate = hits + misses > 0 ? Math.round((hits / (hits + misses)) * 100) : null;
  return (
    <div className="space-y-4">
      <Section
        title="How well remembering is working"
        note="A hit means the server answered from memory; a miss means it had to do the work."
      >
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat label="Hits" value={hits} />
                <Stat label="Misses" value={misses} />
                <Stat
                  label="Hit rate"
                  value={rate === null ? "—" : `${rate}%`}
                  tone={rate === null ? "neutral" : rate < 40 ? "warn" : "ok"}
                />
                <Stat label="Rules you set" value={policies.length} />
              </Stats>
              {tags.length > 0 && (
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {tags.map((t) => (
                    <li
                      key={t}
                      className="flex justify-between border border-line bg-white px-2 py-1"
                    >
                      <span>{words(t)}</span>
                      <span className="tabular-nums text-ink/70">
                        {typeof tagMap[t] === "number" ? secondsText(num(tagMap[t])) : "default"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <FactList
                data={o}
                skip={["policies", "overrides", "counters", "stats", "tags", "hits", "misses"]}
              />
            </div>
          )}
        </Loaded>
      </Section>
      <Section
        title="Rules you have set"
        note="Anything without a rule uses the server's built-in time."
      >
        <ItemList
          rows={policies}
          empty="No rules set. The built-in times apply."
          title={(r) => words(str(r.tag))}
          meta={(r) => [
            { k: "Remembered for", v: secondsText(num(r.ttlSeconds)) },
            { k: "Why", v: str(r.note) },
            { k: "Set", v: str(r.updatedAt) ? when(str(r.updatedAt)) : "" },
          ]}
          actions={(r) => (
            <TwoStep
              danger
              label="Go back to the built-in time"
              sure="Yes, remove the rule"
              onYes={() =>
                void act.run(P.removeCache, "POST", { tag: str(r.tag) }, "Rule removed.")
              }
            />
          )}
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
      </Section>
      <PolicyForm tags={tags} onDone={() => setN((x) => x + 1)} />
    </div>
  );
}

/* ---------- forgetting on purpose ---------- */

export function InvalidationPanel() {
  const [n, setN] = useState(0);
  const recent = useGet<unknown>(P.invalidations, [n]);
  const [tag, setTag] = useState("");
  const [reason, setReason] = useState("");
  const [look, setLook] = useState("");
  const tagQ = useResult<unknown>();
  const act = useAction(() => setN((x) => x + 1));
  const [vTag, setVTag] = useState("");
  const [vKey, setVKey] = useState("");
  const [vVal, setVVal] = useState("");
  const verify = useResult<unknown>();
  const rows = asArr<Rec>(rec(recent.data).invalidations ?? rec(recent.data).recent ?? recent.data);
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Forgetting is safe but not free">
        After you make the server forget a group of answers, the next visitors wait while it works
        them out again. Do it when data on screen is wrong, not as a habit.
      </Banner>
      <FormCard
        title="Make the server forget"
        submit="Forget now"
        danger
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!tag.trim() || reason.trim().length < 5}
        onSubmit={async () => {
          if (
            await act.run(
              P.invalidate,
              "POST",
              { tag: tag.trim(), reason: reason.trim() },
              "Forgotten. The next visits will rebuild it.",
            )
          )
            setReason("");
        }}
      >
        {(!tag.trim() || reason.trim().length < 5) && (
          <p className="text-xs text-ink/60">
            Save is off until a group is named and a reason of at least 5 letters is written.
          </p>
        )}
        <Field
          label="Which group of answers"
          value={tag}
          onChange={setTag}
          max={60}
          hint="The name used in the rules above, for example course-list."
          required
        />
        <Field label="Why" value={reason} onChange={setReason} max={200} required area rows={2} />
      </FormCard>
      <Section title="Recently forgotten">
        <Loaded q={recent}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing has been forgotten on purpose lately."
              title={(r) => words(str(r.tag))}
              meta={(r) => [
                { k: "When", v: when(str(r.at ?? r.createdAt)) },
                { k: "Why", v: str(r.reason) },
                { k: "By", v: str(r.actorName ?? r.by) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="What happened to one group"
        note="Counts of hits, misses and forgetting for a single name."
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[14rem] flex-1">
            <Field label="Group name" value={look} onChange={setLook} max={60} />
          </div>
          <Go
            busy={tagQ.busy}
            disabled={!look.trim()}
            onClick={() => void tagQ.run(`${P.tagReport}?tag=${encodeURIComponent(look.trim())}`)}
          >
            Show
          </Go>
        </div>
        {tagQ.err && (
          <p role="alert" className="text-sm text-red-700">
            {tagQ.err}
          </p>
        )}
        {tagQ.data !== null && <ResultView data={tagQ.data} />}
      </Section>
      <Section
        title="Check that forgetting worked"
        note="Give the answer the page should show now. The server compares it with what it still remembers and tells you if it is stale."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Group name" value={vTag} onChange={setVTag} max={60} />
          <Field
            label="Item"
            value={vKey}
            onChange={setVKey}
            max={120}
            hint="The item's name inside that group."
          />
          <Field
            label="Fresh value"
            value={vVal}
            onChange={setVVal}
            max={500}
            hint="Plain text or a number."
          />
        </div>
        <Go
          busy={verify.busy}
          disabled={!vTag.trim() || !vKey.trim()}
          onClick={() =>
            void verify.run(P.verifyEntry, "POST", {
              tag: vTag.trim(),
              key: vKey.trim(),
              freshValue: Number.isFinite(Number(vVal)) && vVal.trim() ? Number(vVal) : vVal,
            })
          }
        >
          Compare
        </Go>
        {verify.err && (
          <p role="alert" className="text-sm text-red-700">
            {verify.err}
          </p>
        )}
        {verify.data !== null && (
          <>
            {rec(verify.data).stale === true && (
              <Banner tone="danger">The server is still showing an old value.</Banner>
            )}
            {rec(verify.data).stale === false && (
              <Banner tone="ok">The server has the fresh value.</Banner>
            )}
            <ResultView data={verify.data} />
          </>
        )}
      </Section>
    </div>
  );
}

/* ---------- page files and per-role limits ---------- */

function AssetBlock() {
  const [url, setUrl] = useState("");
  const r = useResult<unknown>();
  const bad = url.trim() && !/^https?:\/\//i.test(url.trim());
  return (
    <Section
      title="Are page files served well?"
      note="Checks that scripts, styles and images are compressed, cached by the browser and delivered fast."
    >
      <Field
        label="Address to test (optional)"
        value={url}
        onChange={setUrl}
        placeholder="https://… (leave empty to test this site)"
        max={300}
        hint={
          bad
            ? "The address must start with http:// or https://."
            : "Leave empty to test this site's own files."
        }
      />
      <Go
        busy={r.busy}
        disabled={!!bad}
        onClick={() => void r.run(P.assetProbe, "POST", url.trim() ? { url: url.trim() } : {})}
      >
        Run the check
      </Go>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <>
          {asArr<string>(rec(r.data).problems).length > 0 ? (
            <Banner tone="warn" title="Things to fix">
              <ul className="list-disc pl-5">
                {asArr<string>(rec(r.data).problems).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Banner>
          ) : (
            <Banner tone="ok">No problems found.</Banner>
          )}
          <ResultView data={r.data} skip={["problems"]} />
        </>
      )}
    </Section>
  );
}

const ROLES = [
  { id: "STUDENT", label: "Students" },
  { id: "TRAINER", label: "Trainers" },
  { id: "HOD", label: "Heads of department" },
  { id: "REGISTRAR", label: "Registrars" },
  { id: "FINANCE", label: "Finance staff" },
  { id: "ICT_ADMIN", label: "ICT administrators" },
  { id: "SUPER_ADMIN", label: "Super administrators" },
  { id: "EXTERNAL_VERIFIER", label: "External verifiers" },
];

function RoleLimitBlock() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.roleLimits, [n]);
  const [role, setRole] = useState("");
  const [pct, setPct] = useState("100");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).limits ?? rec(q.data).roles ?? q.data);
  const p = whole(pct);
  const problem = !role
    ? "Choose a group of people."
    : p === null || p < 10 || p > 1000
      ? "Enter a share between 10 and 1000."
      : "";
  return (
    <div className="space-y-4">
      <Section
        title="How often each group may use the system"
        note="100% is the normal allowance. 50% halves it, 200% doubles it. This stops one group from crowding out the others."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Everyone has the normal allowance."
              title={(r) => words(str(r.role))}
              meta={(r) => [{ k: "Allowance", v: `${num(r.multiplierPct)}% of normal` }]}
              tone={(r) => (num(r.multiplierPct) < 50 ? "warn" : undefined)}
              actions={(r) => (
                <TwoStep
                  danger
                  label="Back to normal"
                  sure="Yes, remove"
                  onYes={() =>
                    void act.run(
                      P.removeRoleLimit,
                      "POST",
                      { role: str(r.role) },
                      "Back to the normal allowance.",
                    )
                  }
                />
              )}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Change a group's allowance"
        submit="Save the allowance"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(P.setRoleLimit, "POST", { role, multiplierPct: p }, "Allowance saved.");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Select label="Who" value={role} onChange={setRole} none="Choose…" options={ROLES} />
        <NumBox
          label="Allowance"
          value={pct}
          onChange={setPct}
          min={10}
          max={1000}
          suffix="% of normal"
        />
      </FormCard>
    </div>
  );
}

export function LimitsPanel() {
  return (
    <div className="space-y-4">
      <AssetBlock />
      <RoleLimitBlock />
    </div>
  );
}
