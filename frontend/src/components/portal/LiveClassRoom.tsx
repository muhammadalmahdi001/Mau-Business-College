// A55 — the in-class toolkit for one live session, for the person hosting it and for the people in it.
// Replaces the generated forms for LIVE013 breakout rooms, LIVE014 polls and live quizzes, LIVE016 file sharing, LIVE034 feedback and LIVE035 incident reporting.
// Real routes (all under /registry-live43): /sessions/:id/{polls,breakouts,files,feedback,incidents}, /polls/:id/{open,close,vote,results}, /feedback/form, /incidents/mine.
// The server decides what each role may see or do; a refusal is shown as its own message.
import { useState } from "react";
import { Badge, PortalSection } from "./Primitives";
import { EmptyState } from "./StateViews";
import { Loaded, Notice, Row, TabPanel, Tabs, useAction, useGet } from "./ui51";
import { FileUpload, asRows, type Rec } from "./ui52";
import { apiFetch } from "../../lib/api";

const B = "/registry-live43";
type Poll = {
  id: string;
  question: string;
  kind: "poll" | "quiz";
  status: string;
  options: string[];
};
type PollResult = {
  total: number;
  results?: { label: string; votes: number; percent: number; correct?: boolean }[];
  correctPercent: number | null;
  mine: number | null;
  youWereRight: boolean | null;
};
const TABS = [
  { id: "polls", label: "Polls and quizzes" },
  { id: "rooms", label: "Breakout rooms" },
  { id: "files", label: "Shared files" },
  { id: "feedback", label: "Class feedback" },
  { id: "problems", label: "Report a problem" },
];
const tone = (s: string) =>
  (s === "open" ? "ok" : s === "closed" ? "neutral" : "warn") as "ok" | "warn" | "neutral";

/* ---------------- polls ---------------- */
function Bars({ r, mine }: { r: PollResult; mine: number | null }) {
  if (!r.results)
    return (
      <p className="text-sm text-ink/70">
        Results appear when the poll closes. You have {mine === null ? "not voted yet" : "voted"}.
      </p>
    );
  return (
    <div className="space-y-2">
      {r.results.map((x, i) => (
        <div key={i} className="text-sm">
          <div className="flex justify-between gap-2">
            <span>
              {x.label}
              {x.correct ? " ✓" : ""}
              {mine === i ? " (your vote)" : ""}
            </span>
            <span className="text-ink/70">
              {x.votes} · {x.percent}%
            </span>
          </div>
          <div
            className="mt-0.5 h-2 w-full bg-ink/10"
            role="img"
            aria-label={`${x.label}: ${x.percent}%`}
          >
            <div
              className={`h-2 ${x.correct ? "bg-forest" : "bg-navy"}`}
              style={{ width: `${x.percent}%` }}
            />
          </div>
        </div>
      ))}
      <p className="text-xs text-ink/60">
        {r.total} vote(s){r.correctPercent !== null ? ` · ${r.correctPercent}% got it right` : ""}
        {r.youWereRight !== null ? ` · you were ${r.youWereRight ? "right" : "not right"}` : ""}
      </p>
    </div>
  );
}

function PollCard({ poll, host, onChanged }: { poll: Poll; host: boolean; onChanged: () => void }) {
  const res = useGet<PollResult>(`${B}/polls/${poll.id}/results`, [poll.status]);
  const act = useAction(() => {
    res.reload();
    onChanged();
  });
  const voted = res.data?.mine ?? null;
  return (
    <li className="border border-line p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="font-medium">{poll.question}</span>
        <span className="flex gap-2">
          <Badge tone="neutral">{poll.kind}</Badge>
          <Badge tone={tone(poll.status)}>{poll.status}</Badge>
        </span>
      </div>
      <div className="mt-2">
        {poll.status === "open" && !host && (
          <fieldset>
            <legend className="sr-only">Your answer</legend>
            <div className="space-y-1">
              {poll.options.map((o, i) => (
                <label key={i} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={`p-${poll.id}`}
                    checked={voted === i}
                    disabled={act.busy}
                    onChange={() =>
                      act.run(
                        `${B}/polls/${poll.id}/vote`,
                        "POST",
                        { optionIndex: i },
                        "Vote recorded.",
                      )
                    }
                  />
                  {o}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {(host || poll.status === "closed") && res.data && <Bars r={res.data} mine={voted} />}
        {host && poll.status === "draft" && (
          <ul className="list-disc pl-5 text-sm text-ink/80">
            {poll.options.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        )}
      </div>
      <Notice msg={act.msg} err={act.err} />
      {host && (
        <div className="mt-2 flex gap-3 text-sm">
          {poll.status === "draft" && (
            <button
              type="button"
              className="text-navy underline"
              disabled={act.busy}
              onClick={() =>
                act.run(`${B}/polls/${poll.id}/open`, "POST", undefined, "Poll opened.")
              }
            >
              Open for answers
            </button>
          )}
          {poll.status === "open" && (
            <button
              type="button"
              className="text-navy underline"
              disabled={act.busy}
              onClick={() =>
                act.run(`${B}/polls/${poll.id}/close`, "POST", undefined, "Poll closed.")
              }
            >
              Close and show results
            </button>
          )}
          {poll.status === "open" && (
            <button type="button" className="text-navy underline" onClick={() => res.reload()}>
              Refresh counts
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function NewPoll({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"poll" | "quiz">("poll");
  const [opts, setOpts] = useState(["", ""]);
  const [correct, setCorrect] = useState(0);
  const [anon, setAnon] = useState(true);
  const act = useAction(() => {
    setQ("");
    setOpts(["", ""]);
    setCorrect(0);
    onDone();
  });
  const clean = opts.map((o) => o.trim()).filter(Boolean);
  const bad =
    q.trim().length < 3
      ? "Write the question."
      : clean.length < 2
        ? "Give at least two options."
        : new Set(clean.map((o) => o.toLowerCase())).size !== clean.length
          ? "Options must be different."
          : "";
  return (
    <form
      className="max-w-xl space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (bad) return;
        await act.run(
          `${B}/sessions/${sessionId}/polls`,
          "POST",
          {
            question: q.trim(),
            options: clean,
            kind,
            anonymous: anon,
            ...(kind === "quiz" ? { correctIndex: Math.min(correct, clean.length - 1) } : {}),
          },
          "Saved as a draft. Open it when you are ready.",
        );
      }}
    >
      <Row label="Question">
        {(id) => (
          <input
            id={id}
            className="input w-full"
            value={q}
            maxLength={300}
            onChange={(e) => setQ(e.target.value)}
          />
        )}
      </Row>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-1">
          <input type="radio" checked={kind === "poll"} onChange={() => setKind("poll")} />
          Poll (no right answer)
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={kind === "quiz"} onChange={() => setKind("quiz")} />
          Quiz (one right answer)
        </label>
      </div>
      <div className="space-y-2">
        {opts.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            {kind === "quiz" && (
              <input
                type="radio"
                aria-label={`Option ${i + 1} is correct`}
                checked={correct === i}
                onChange={() => setCorrect(i)}
              />
            )}
            <input
              aria-label={`Option ${i + 1}`}
              className="input flex-1"
              placeholder={`Option ${i + 1}`}
              maxLength={150}
              value={o}
              onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {opts.length > 2 && (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => {
                  setOpts(opts.filter((_, j) => j !== i));
                  if (correct >= opts.length - 1) setCorrect(0);
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        {opts.length < 8 && (
          <button
            type="button"
            className="text-sm text-navy underline"
            onClick={() => setOpts([...opts, ""])}
          >
            Add an option
          </button>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />
        Hide who voted for what
      </label>
      {bad && <p className="text-sm text-ink/70">{bad}</p>}
      <Notice msg={act.msg} err={act.err} />
      <button className="btn-primary disabled:opacity-50" disabled={act.busy || !!bad}>
        Save poll
      </button>
    </form>
  );
}

function Polls({ sessionId, host }: { sessionId: string; host: boolean }) {
  const q = useGet<Poll[]>(`${B}/sessions/${sessionId}/polls`, [sessionId]);
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      {host && (
        <div>
          {adding ? (
            <NewPoll
              sessionId={sessionId}
              onDone={() => {
                setAdding(false);
                q.reload();
              }}
            />
          ) : (
            <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
              New poll or quiz
            </button>
          )}
        </div>
      )}
      <Loaded q={q}>
        {(d) =>
          d.length ? (
            <ul className="space-y-3">
              {d.map((p) => (
                <PollCard key={p.id} poll={p} host={host} onChanged={q.reload} />
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No polls yet"
              hint={
                host
                  ? "Create one to check understanding during the class."
                  : "Your trainer's polls appear here while the class runs."
              }
            />
          )
        }
      </Loaded>
      {!host && (
        <button type="button" className="text-sm text-navy underline" onClick={q.reload}>
          Check for new polls
        </button>
      )}
    </div>
  );
}

/* ---------------- breakout rooms ---------------- */
function Rooms({ sessionId, host }: { sessionId: string; host: boolean }) {
  const q = useGet<Rec[]>(`${B}/sessions/${sessionId}/breakouts`, [sessionId]);
  const act = useAction(() => q.reload());
  const [n, setN] = useState("4");
  const [strategy, setStrategy] = useState("even");
  const [cap, setCap] = useState("");
  const [url, setUrl] = useState("");
  const [linkErr, setLinkErr] = useState("");
  return (
    <div className="space-y-4">
      {host && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            await act.run(
              `${B}/sessions/${sessionId}/breakouts`,
              "POST",
              { rooms: Number(n), strategy, ...(cap ? { capacity: Number(cap) } : {}) },
              "Rooms created and students placed.",
            );
          }}
        >
          <Row label="Rooms">
            {(id) => (
              <input
                id={id}
                type="number"
                min={1}
                max={30}
                className="input w-24"
                value={n}
                onChange={(e) => setN(e.target.value)}
              />
            )}
          </Row>
          <Row label="Place students">
            {(id) => (
              <select
                id={id}
                className="input"
                value={strategy}
                onChange={(e) => setStrategy(e.target.value)}
              >
                <option value="even">Evenly, in list order</option>
                <option value="random">At random</option>
              </select>
            )}
          </Row>
          <Row label="Max per room" hint="Optional">
            {(id) => (
              <input
                id={id}
                type="number"
                min={2}
                max={35}
                className="input w-24"
                value={cap}
                onChange={(e) => setCap(e.target.value)}
              />
            )}
          </Row>
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !Number(n)}>
            Create rooms
          </button>
          <button
            type="button"
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              act.run(
                `${B}/sessions/${sessionId}/breakouts/close`,
                "POST",
                undefined,
                "All rooms closed; everyone is back in the main class.",
              )
            }
          >
            Close all rooms
          </button>
        </form>
      )}
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(d) => {
          const rows = asRows(d);
          if (!rows.length)
            return (
              <EmptyState
                title="No breakout rooms"
                hint={
                  host
                    ? "Create rooms to split the class into groups."
                    : "If your trainer splits the class into groups, your room appears here."
                }
              />
            );
          return (
            <ul className="grid gap-2 sm:grid-cols-2">
              {rows.map((r) => (
                <li
                  key={String(r.id)}
                  className={`border p-3 text-sm ${r.mine ? "border-navy" : "border-line"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">
                      {String(r.name)}
                      {r.mine ? " (you)" : ""}
                    </span>
                    <Badge tone={tone(String(r.status))}>{String(r.status)}</Badge>
                  </div>
                  <p className="mt-1 text-ink/70">
                    {String(r.count)} student(s){r.capacity ? ` of ${String(r.capacity)}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
      {!host && (
        <div>
          <button
            type="button"
            className="btn-primary"
            onClick={async () => {
              setLinkErr("");
              try {
                const r = await apiFetch<{ url: string }>(
                  `${B}/sessions/${sessionId}/breakouts/my-link`,
                );
                setUrl(r.url);
                window.open(r.url, "_blank", "noopener");
              } catch (e) {
                setUrl("");
                setLinkErr(e instanceof Error ? e.message : "No room link.");
              }
            }}
          >
            Join my room
          </button>
          {linkErr && (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {linkErr}
            </p>
          )}
          {url && (
            <p className="mt-1 text-xs text-ink/60">
              If it did not open,{" "}
              <a className="underline" href={url} target="_blank" rel="noopener noreferrer">
                use this link
              </a>
              .
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- files ---------------- */
function Files({ sessionId, host }: { sessionId: string; host: boolean }) {
  const q = useGet<Rec[]>(`${B}/sessions/${sessionId}/files`, [sessionId]);
  const act = useAction(() => q.reload());
  const [audience, setAudience] = useState("all");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState("");
  const open = async (id: string) => {
    setErr("");
    try {
      const f = await apiFetch<{ assetId: string; url: string }>(`${B}/session-files/${id}`);
      const u = await apiFetch<{ url: string }>(`/media/${f.assetId}/url`);
      window.open(u.url, "_blank", "noopener");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not open the file.");
    }
  };
  return (
    <div className="space-y-4">
      {host && (
        <div className="max-w-xl space-y-2 border border-line p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Row label="Label" hint="Optional">
              {(id) => (
                <input
                  id={id}
                  className="input w-full"
                  value={label}
                  maxLength={150}
                  onChange={(e) => setLabel(e.target.value)}
                />
              )}
            </Row>
            <Row label="Who can open it">
              {(id) => (
                <select
                  id={id}
                  className="input w-full"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                >
                  <option value="all">Everyone in the class</option>
                  <option value="staff">Staff only</option>
                </select>
              )}
            </Row>
          </div>
          <FileUpload
            label="Choose a file to share"
            onDone={(f) => {
              void act.run(
                `${B}/sessions/${sessionId}/files`,
                "POST",
                { assetId: f.id, audience, ...(label ? { label } : {}) },
                "File shared.",
              );
              setLabel("");
            }}
          />
        </div>
      )}
      <Notice msg={act.msg} err={act.err || err} />
      <Loaded q={q}>
        {(d) => {
          const rows = asRows(d);
          return rows.length ? (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li
                  key={String(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{String(r.label ?? "Shared file")}</span>{" "}
                    <span className="text-ink/60">
                      {r.sizeBytes
                        ? `${Math.max(1, Math.round(Number(r.sizeBytes) / 1024))} KB`
                        : ""}{" "}
                      {r.audience === "staff" ? "· staff only" : ""}
                    </span>
                  </span>
                  <span className="flex gap-3">
                    <button
                      type="button"
                      className="text-navy underline"
                      onClick={() => open(String(r.id))}
                    >
                      Open
                    </button>
                    {host && (
                      <button
                        type="button"
                        className="text-navy underline"
                        onClick={() =>
                          act.run(
                            `${B}/session-files/${String(r.id)}`,
                            "DELETE",
                            undefined,
                            "File removed.",
                          )
                        }
                      >
                        Remove
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No files shared in this class" />
          );
        }}
      </Loaded>
    </div>
  );
}

/* ---------------- feedback ---------------- */
function GiveFeedback({ sessionId }: { sessionId: string }) {
  const form = useGet<{ questions: { key: string; label: string }[]; scale: string }>(
    `${B}/feedback/form`,
  );
  const mine = useGet<{ given: boolean }>(`${B}/sessions/${sessionId}/feedback/mine`, [sessionId]);
  const [r, setR] = useState<Record<string, number>>({});
  const [c, setC] = useState("");
  const act = useAction(() => mine.reload());
  return (
    <Loaded q={form}>
      {(f) =>
        mine.data?.given ? (
          <p className="text-sm">Thank you — your feedback for this class has been sent.</p>
        ) : (
          <form
            className="max-w-xl space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/sessions/${sessionId}/feedback`,
                "POST",
                { ratings: r, ...(c.trim() ? { comment: c.trim() } : {}) },
                "Thank you for your feedback.",
              );
            }}
          >
            <p className="text-sm text-ink/70">
              {f.scale}. Your answers help your trainer improve the next class.
            </p>
            {f.questions.map((q) => (
              <fieldset key={q.key}>
                <legend className="text-sm font-medium">{q.label}</legend>
                <div className="mt-1 flex gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label
                      key={n}
                      className={`flex h-10 w-10 cursor-pointer items-center justify-center border text-sm ${r[q.key] === n ? "border-navy bg-navy text-white" : "border-line"}`}
                    >
                      <input
                        type="radio"
                        className="sr-only"
                        name={q.key}
                        checked={r[q.key] === n}
                        onChange={() => setR({ ...r, [q.key]: n })}
                      />
                      {n}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <Row label="Anything else?" hint="Optional">
              {(id) => (
                <textarea
                  id={id}
                  rows={3}
                  maxLength={1000}
                  className="input w-full"
                  value={c}
                  onChange={(e) => setC(e.target.value)}
                />
              )}
            </Row>
            <Notice msg={act.msg} err={act.err} />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || f.questions.some((q) => !r[q.key])}
            >
              Send feedback
            </button>
          </form>
        )
      }
    </Loaded>
  );
}
function FeedbackSummary({ sessionId }: { sessionId: string }) {
  const q = useGet<{
    responses: number;
    per: { key: string; label: string; average: number | null }[];
    concerns: string[];
    comments: string[];
  }>(`${B}/sessions/${sessionId}/feedback`, [sessionId]);
  return (
    <Loaded q={q}>
      {(d) =>
        !d.responses ? (
          <EmptyState
            title="No feedback yet"
            hint="Students can rate the class once it has ended."
          />
        ) : (
          <div className="space-y-3 text-sm">
            <p>{d.responses} response(s).</p>
            <div className="space-y-2">
              {d.per.map((p) => (
                <div key={p.key}>
                  <div className="flex justify-between">
                    <span>{p.label}</span>
                    <span>{p.average ?? "–"} / 5</span>
                  </div>
                  <div className="h-2 bg-ink/10">
                    <div
                      className={`h-2 ${p.average !== null && p.average < 3.5 ? "bg-red-500" : "bg-forest"}`}
                      style={{ width: `${((p.average ?? 0) / 5) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            {d.concerns.length > 0 && (
              <p className="text-red-700">Worth a look: {d.concerns.join(", ")}.</p>
            )}
            {d.comments.length > 0 && (
              <div>
                <p className="font-medium">Comments</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-ink/80">
                  {d.comments.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )
      }
    </Loaded>
  );
}

/* ---------------- incidents ---------------- */
const CATS = [
  "technical",
  "abuse",
  "disruption",
  "privacy",
  "safety",
  "academic_integrity",
  "other",
];
const SEV = ["low", "medium", "high", "critical"];
function Problems({ sessionId, host }: { sessionId: string; host: boolean }) {
  const mine = useGet<Rec[]>(`${B}/incidents/mine`, [sessionId]);
  const queue = useGet<Rec[]>(host ? `${B}/incidents?sessionId=${sessionId}` : null, [sessionId]);
  const [cat, setCat] = useState("technical");
  const [sev, setSev] = useState("medium");
  const [detail, setDetail] = useState("");
  const act = useAction(() => {
    setDetail("");
    mine.reload();
    queue.reload();
  });
  const resolve = useAction(() => queue.reload());
  const [note, setNote] = useState<Record<string, string>>({});
  const nice = (s: string) => s.replace(/_/g, " ");
  return (
    <div className="space-y-5">
      <form
        className="max-w-xl space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          await act.run(
            `${B}/sessions/${sessionId}/incidents`,
            "POST",
            { category: cat, severity: sev, detail: detail.trim() },
            "Reported. The right team has been told.",
          );
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Row label="What kind of problem?">
            {(id) => (
              <select
                id={id}
                className="input w-full"
                value={cat}
                onChange={(e) => setCat(e.target.value)}
              >
                {CATS.map((c) => (
                  <option key={c} value={c}>
                    {nice(c)}
                  </option>
                ))}
              </select>
            )}
          </Row>
          <Row label="How serious?">
            {(id) => (
              <select
                id={id}
                className="input w-full"
                value={sev}
                onChange={(e) => setSev(e.target.value)}
              >
                {SEV.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </Row>
        </div>
        <Row label="What happened?" hint="At least a sentence.">
          {(id) => (
            <textarea
              id={id}
              rows={3}
              maxLength={3000}
              className="input w-full"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
            />
          )}
        </Row>
        <Notice msg={act.msg} err={act.err} />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || detail.trim().length < 10}
        >
          Send report
        </button>
      </form>
      {host && (
        <PortalSection title="Reports for this class">
          <Notice msg={resolve.msg} err={resolve.err} />
          <Loaded q={queue}>
            {(d) => {
              const rows = asRows(d);
              return rows.length ? (
                <ul className="space-y-2">
                  {rows.map((r) => {
                    const id = String(r.id);
                    const open = !/resolved|closed/i.test(String(r.status));
                    return (
                      <li key={id} className="border border-line p-3 text-sm">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium">
                            {nice(String(r.category))} · {String(r.severity)}
                          </span>
                          <Badge tone={open ? "warn" : "ok"}>{String(r.status)}</Badge>
                        </div>
                        <p className="mt-1 text-ink/80">{String(r.detail ?? "")}</p>
                        {open && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <input
                              aria-label="Resolution note"
                              placeholder="What was done (5+ characters)"
                              className="input min-w-[12rem] flex-1"
                              value={note[id] ?? ""}
                              onChange={(e) => setNote({ ...note, [id]: e.target.value })}
                            />
                            <button
                              type="button"
                              className="text-navy underline disabled:opacity-50"
                              disabled={resolve.busy || (note[id] ?? "").trim().length < 5}
                              onClick={() =>
                                resolve.run(
                                  `${B}/incidents/${id}/resolve`,
                                  "POST",
                                  { note: (note[id] ?? "").trim() },
                                  "Marked resolved.",
                                )
                              }
                            >
                              Resolve
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-ink/70">No reports for this class.</p>
              );
            }}
          </Loaded>
        </PortalSection>
      )}
      <div>
        <h3 className="font-display text-base">Your reports</h3>
        <div className="mt-2">
          <Loaded q={mine}>
            {(d) => {
              const rows = asRows(d);
              return rows.length ? (
                <ul className="space-y-2 text-sm">
                  {rows.map((r) => (
                    <li key={String(r.id)} className="border border-line p-2">
                      <span className="font-medium">{nice(String(r.category))}</span> ·{" "}
                      {String(r.severity)} ·{" "}
                      <Badge tone={/resolved|closed/i.test(String(r.status)) ? "ok" : "warn"}>
                        {String(r.status)}
                      </Badge>
                      {r.resolutionNote ? (
                        <p className="mt-1 text-ink/70">{String(r.resolutionNote)}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/70">You have not reported anything.</p>
              );
            }}
          </Loaded>
        </div>
      </div>
    </div>
  );
}

export default function LiveClassRoom({ sessionId, host }: { sessionId: string; host: boolean }) {
  const [tab, setTab] = useState("polls");
  return (
    <div className="space-y-4">
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Live class tools" />
      <TabPanel id={tab}>
        {tab === "polls" && <Polls sessionId={sessionId} host={host} />}
        {tab === "rooms" && <Rooms sessionId={sessionId} host={host} />}
        {tab === "files" && <Files sessionId={sessionId} host={host} />}
        {tab === "feedback" &&
          (host ? (
            <FeedbackSummary sessionId={sessionId} />
          ) : (
            <GiveFeedback sessionId={sessionId} />
          ))}
        {tab === "problems" && <Problems sessionId={sessionId} host={host} />}
      </TabPanel>
    </div>
  );
}
