// A62 REL — releases: making a version, writing its notes, getting it approved, and planning how to undo it.
// Real routes (under /registry-rel41): GET /releases, GET /releases/suggest, POST /releases, GET /releases/:id, POST /releases/:id/notes, POST /release-notes/:id/remove,
// GET /releases/:id/notes, GET /release-notes/public, POST /releases/:id/submit, POST /releases/:id/decide, GET /releases/:id/approval, POST /releases/:id/rework,
// GET /approvals/waiting, POST /releases/:id/rollback-plan, POST /rollback-plans/:id/rehearsed, GET /releases/:id/rollback-plans, GET /audit.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { B, ReleaseSelect, useReleases, type ReleaseRow } from "./scope";

const CHANNELS = ["stable", "rc", "hotfix"];
const CATS = ["feature", "improvement", "fix", "security", "migration", "breaking", "deprecation"];
const VERSION = /^v?\d+\.\d+\.\d+([-+][\w.]+)?$/;

export function VersionsPanel() {
  const { releases, reload } = useReleases();
  const sug = useGet<unknown>(`${B}/releases/suggest`);
  const [f, setF] = useState({ version: "", channel: "stable", summary: "", commitSha: "" });
  const [migs, setMigs] = useState<string[]>([]);
  const act = useAction(reload);
  const s = rec(sug.data);
  const problem = !VERSION.test(f.version.trim())
    ? "A version looks like 1.4.0."
    : f.summary.trim().length < 10
      ? "Describe what is in this release (at least 10 characters)."
      : "";
  return (
    <div className="space-y-4">
      <FormCard
        title="Start a release"
        note="A release is a numbered package of changes. It begins as a draft; notes and approval come next."
        submit="Create the release"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/releases`,
              "POST",
              {
                version: f.version.trim(),
                channel: f.channel,
                summary: f.summary.trim(),
                ...(f.commitSha.trim() ? { commitSha: f.commitSha.trim() } : {}),
                ...(migs.filter(Boolean).length ? { migrationNames: migs.filter(Boolean) } : {}),
              },
              "Release created.",
            )
          ) {
            setF({ ...f, version: "", summary: "", commitSha: "" });
            setMigs([]);
          }
        }}
      >
        <Loaded q={sug}>
          {() =>
            str(s.version ?? s.next) ? (
              <Banner tone="neutral" title={`Suggested next version: ${str(s.version ?? s.next)}`}>
                <Go quiet onClick={() => setF({ ...f, version: str(s.version ?? s.next) })}>
                  Use it
                </Go>
                {str(s.reason) ? ` ${str(s.reason)}` : ""}
              </Banner>
            ) : null
          }
        </Loaded>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label="Version"
            value={f.version}
            onChange={(v) => setF({ ...f, version: v })}
            max={40}
          />
          <Select
            label="Channel"
            value={f.channel}
            onChange={(v) => setF({ ...f, channel: v })}
            options={CHANNELS.map((c) => ({ id: c, label: words(c) }))}
          />
          <Field
            label="Commit (optional)"
            value={f.commitSha}
            onChange={(v) => setF({ ...f, commitSha: v })}
            max={60}
          />
        </div>
        <Field
          label="What is in it"
          area
          rows={3}
          value={f.summary}
          onChange={(v) => setF({ ...f, summary: v })}
          max={1000}
        />
        <LineList
          label="Database migrations"
          items={migs}
          onChange={setMigs}
          max={100}
          addLabel="Add a migration"
        />
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <Section title="All releases">
        <ItemList
          rows={releases.map((r) => r.raw)}
          empty="No release yet."
          title={(r) => `Version ${str(r.version)}`}
          status={(r) => str(r.state ?? r.status)}
          meta={(r) => [
            { k: "Channel", v: words(str(r.channel)) },
            { k: "Summary", v: str(r.summary) },
            { k: "Created", v: when(str(r.createdAt)) },
          ]}
        />
      </Section>
    </div>
  );
}

export function NotesPanel() {
  const { releases } = useReleases();
  const [id, setId] = useState("");
  const [aud, setAud] = useState<"staff" | "public">("staff");
  const [n, setN] = useState(0);
  const notes = useGet<unknown>(id ? `${B}/releases/${id}/notes?audience=${aud}` : null, [
    id,
    aud,
    n,
  ]);
  const pub = useGet<unknown>(`${B}/release-notes/public`);
  const detail = useGet<unknown>(id ? `${B}/releases/${id}` : null, [id, n]);
  const [cat, setCat] = useState("feature");
  const [text, setText] = useState("");
  const [forWho, setForWho] = useState<"staff" | "public">("public");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(notes.data).notes ?? rec(notes.data).items);
  const grouped = rec(rec(notes.data).byCategory);
  const d = rec(detail.data);
  return (
    <div className="space-y-4">
      <ReleaseSelect value={id} onChange={setId} releases={releases} />
      {id && (
        <>
          <Section title={`Version ${str(d.version)}`}>
            <Loaded q={detail}>{() => <ResultView data={d} skip={["notes"]} />}</Loaded>
          </Section>
          <FormCard
            title="Add a note"
            note="Public notes are shown to everyone on the What's new page. Staff notes stay inside."
            submit="Add the note"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={text.trim().length < 5}
            onSubmit={async () => {
              if (
                await act.run(
                  `${B}/releases/${id}/notes`,
                  "POST",
                  { category: cat, text: text.trim(), audience: forWho },
                  "Note added.",
                )
              )
                setText("");
            }}
          >
            <Select
              label="Kind of change"
              value={cat}
              onChange={setCat}
              options={CATS.map((c) => ({ id: c, label: words(c) }))}
            />
            <Field
              label="Note"
              area
              rows={2}
              value={text}
              onChange={setText}
              max={600}
              hint="Say what changed for the reader, in plain words."
            />
            <Segmented
              name="Who reads it"
              value={forWho}
              onChange={setForWho}
              options={[
                { id: "public", label: "Everyone" },
                { id: "staff", label: "Staff only" },
              ]}
            />
          </FormCard>
          <Section
            title="Notes"
            action={
              <Segmented
                name="View as"
                value={aud}
                onChange={setAud}
                options={[
                  { id: "staff", label: "Staff view" },
                  { id: "public", label: "Public view" },
                ]}
              />
            }
          >
            <Loaded q={notes}>
              {() =>
                rows.length ? (
                  <ItemList
                    rows={rows}
                    title={(r) => str(r.text)}
                    status={(r) => words(str(r.category))}
                    meta={(r) => [{ k: "For", v: words(str(r.audience)) }]}
                    actions={(r) => (
                      <TwoStep
                        label="Remove"
                        danger
                        sure="Yes, remove"
                        onYes={() =>
                          void act.run(
                            `${B}/release-notes/${str(r.id)}/remove`,
                            "POST",
                            undefined,
                            "Note removed.",
                          )
                        }
                      />
                    )}
                  />
                ) : Object.keys(grouped).length ? (
                  <ResultView data={grouped} />
                ) : (
                  <p className="text-sm text-ink/60">No notes yet.</p>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
      <Section title="What's new, as the public sees it">
        <Loaded q={pub}>
          {() => <ResultView data={pub.data} caption="Public notes" max={4} />}
        </Loaded>
      </Section>
    </div>
  );
}

export function ApprovalPanel() {
  const { releases, reload } = useReleases();
  const [id, setId] = useState("");
  const [n, setN] = useState(0);
  const waiting = useGet<unknown>(`${B}/approvals/waiting`, [n]);
  const status = useGet<unknown>(id ? `${B}/releases/${id}/approval` : null, [id, n]);
  const [comment, setComment] = useState("");
  const act = useAction(() => {
    setN((x) => x + 1);
    reload();
  });
  const st = rec(status.data);
  const rows = asArr<Rec>(rec(waiting.data).releases ?? waiting.data);
  return (
    <div className="space-y-4">
      <Section
        title="Waiting for a decision"
        note="Releases that have been sent for approval. The person who made a release cannot approve it."
      >
        <Loaded q={waiting}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing is waiting."
              title={(r) => `Version ${str(r.version)}`}
              meta={(r) => [
                { k: "Summary", v: str(r.summary) },
                { k: "Submitted", v: when(str(r.submittedAt ?? r.updatedAt)) },
              ]}
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  onClick={() => setId(str(r.id))}
                >
                  Open
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
      <ReleaseSelect value={id} onChange={setId} releases={releases} />
      {id && (
        <Section title="Approval for this release">
          <Loaded q={status}>
            {() => (
              <>
                <ResultView data={st} caption="Approvals" />
                <Field
                  label="Your comment (needed to reject)"
                  area
                  rows={2}
                  value={comment}
                  onChange={setComment}
                  max={500}
                />
              </>
            )}
          </Loaded>
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Send for approval"
              sure="Yes, submit it"
              onYes={() =>
                void act.run(`${B}/releases/${id}/submit`, "POST", undefined, "Sent for approval.")
              }
            />
            <TwoStep
              label="Approve"
              sure="Yes, approve"
              onYes={() =>
                void act.run(
                  `${B}/releases/${id}/decide`,
                  "POST",
                  { decision: "approve", ...(comment.trim() ? { comment: comment.trim() } : {}) },
                  "Approved.",
                )
              }
            />
            <TwoStep
              label="Reject"
              danger
              sure="Yes, reject"
              disabled={comment.trim().length < 5}
              onYes={() =>
                void act.run(
                  `${B}/releases/${id}/decide`,
                  "POST",
                  { decision: "reject", comment: comment.trim() },
                  "Rejected.",
                )
              }
            />
            <TwoStep
              label="Send back to draft"
              sure="Yes, rework it"
              onYes={() =>
                void act.run(`${B}/releases/${id}/rework`, "POST", undefined, "Back to draft.")
              }
            />
          </div>
          {act.msg && (
            <p role="status" className="text-sm text-forest">
              {act.msg}
            </p>
          )}
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
        </Section>
      )}
    </div>
  );
}

export function RollbackPlansPanel() {
  const { releases } = useReleases();
  const [id, setId] = useState("");
  const [target, setTarget] = useState("");
  const [n, setN] = useState(0);
  const plans = useGet<unknown>(id ? `${B}/releases/${id}/rollback-plans` : null, [id, n]);
  const make = useResult<unknown>();
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(plans.data).plans ?? plans.data);
  const cur = releases.find((r) => r.id === id);
  return (
    <div className="space-y-4">
      <ReleaseSelect
        value={id}
        onChange={(v) => {
          setId(v);
          setTarget("");
          make.clear();
        }}
        releases={releases}
        label="Plan the way back from"
      />
      {id && (
        <>
          <FormCard
            title="Write a rollback plan"
            note="Lists what to undo, in order, if this release has to be reversed. A plan counts only after it has been rehearsed."
            submit="Write the plan"
            busy={make.busy}
            err={make.err}
            onSubmit={async () => {
              await make.run(
                `${B}/releases/${id}/rollback-plan`,
                "POST",
                target ? { targetVersion: target } : {},
              );
              setN((x) => x + 1);
            }}
          >
            <Select
              label="Go back to (optional)"
              value={target}
              onChange={setTarget}
              options={releases
                .filter((r) => r.id !== id)
                .map((r) => ({ id: r.version, label: `Version ${r.version}` }))}
              none="The previous release"
            />
            {make.data !== null && <ResultView data={make.data} caption="New plan" />}
          </FormCard>
          <Section title={`Plans for version ${cur?.version ?? ""}`}>
            <Loaded q={plans}>
              {() => (
                <ItemList
                  rows={rows}
                  empty="No plan yet."
                  title={(r) => `Back to ${str(r.targetVersion ?? r.target)}`}
                  status={(r) => (r.rehearsedAt ? "rehearsed" : "not rehearsed")}
                  tone={(r) => (r.rehearsedAt ? undefined : "warn")}
                  meta={(r) => [
                    { k: "Written", v: when(str(r.createdAt)) },
                    { k: "Steps", v: String(asArr(r.steps).length) },
                  ]}
                  body={(r) => (
                    <ol className="list-decimal space-y-0.5 pl-5">
                      {asArr<unknown>(r.steps).map((x, i) => (
                        <li key={i}>
                          {typeof x === "string" ? x : str(rec(x).text ?? rec(x).step)}
                        </li>
                      ))}
                    </ol>
                  )}
                  actions={(r) =>
                    r.rehearsedAt ? null : (
                      <TwoStep
                        label="Mark as rehearsed"
                        sure="Yes, we rehearsed it"
                        onYes={() =>
                          void act.run(
                            `${B}/rollback-plans/${str(r.id)}/rehearsed`,
                            "POST",
                            undefined,
                            "Marked as rehearsed.",
                          )
                        }
                      />
                    )
                  }
                />
              )}
            </Loaded>
            {act.msg && (
              <p role="status" className="text-sm text-forest">
                {act.msg}
              </p>
            )}
            {act.err && (
              <p role="alert" className="text-sm text-red-700">
                {act.err}
              </p>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

export function AuditPanel() {
  const { releases } = useReleases();
  const [rel, setRel] = useState("");
  const [env, setEnv] = useState("");
  const [page, setPage] = useState(1);
  const q = useGet<unknown>(`${B}/audit?releaseId=${rel}&environment=${env}&page=${page}`, [
    rel,
    env,
    page,
  ]);
  const rows = asArr<Rec>(rec(q.data).events ?? rec(q.data).rows ?? q.data);
  return (
    <Section
      title="Everything that happened to releases"
      note="A permanent record of releases, approvals, deployments and rollbacks."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <ReleaseSelect
          value={rel}
          onChange={(v) => {
            setRel(v);
            setPage(1);
          }}
          releases={releases as ReleaseRow[]}
          label="Only this release"
        />
        <Select
          label="Only this environment"
          value={env}
          onChange={(v) => {
            setEnv(v);
            setPage(1);
          }}
          options={["test", "staging", "production"].map((e) => ({ id: e, label: words(e) }))}
          none="All environments"
        />
      </div>
      <Loaded q={q}>
        {() => (
          <>
            <AutoTable
              caption="Release audit"
              rows={rows.map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "action", "environment", "by", "detail"]}
              empty="Nothing recorded for this filter."
              max={6}
            />
            <div className="flex items-center gap-3 text-sm">
              <Go quiet disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Newer
              </Go>
              <span>Page {page}</span>
              <Go quiet disabled={rows.length < 20} onClick={() => setPage(page + 1)}>
                Older
              </Go>
            </div>
          </>
        )}
      </Loaded>
      <Stats>
        <Stat label="On this page" value={num(rows.length)} />
      </Stats>
    </Section>
  );
}
