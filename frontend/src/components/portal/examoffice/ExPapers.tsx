// A61 EXM — the paper itself: versions of an exam paper, the documents that go with it (marking scheme, answer key), archiving after the exam, and course snapshots for comparing before and after.
// Real routes (under /registry-exams): POST|GET /assessments/:id/versions, POST /versions/:id/approve|withdraw, GET /versions/:id/compare/:otherId,
// POST|GET /assessments/:id/documents, GET /documents/:id, POST /assessments/:id/archive, GET /archives, GET /assessments/:id/archive/verify,
// POST|GET /courses/:id/snapshots, GET /snapshots/:id, GET /snapshots/:id/compare/:otherId.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep, useCall } from "../ui56";
import { Banner, DateTimeField, clip, label as words, num, rec, str } from "../ui57";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Aside, Block, FormCard, Select } from "../ui60";
import {
  AssessmentScope,
  Choose1,
  FactList,
  Pane,
  Result,
  iso,
  rowsIn,
  tx,
  useCourseList,
} from "../ui61";

export const EX = "/registry-exams";

function Versions({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/assessments/${id}/versions`, [id]);
  const [label, setLabel] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const cmp = useCall<unknown>();
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "versions", "items");
  const opts = rows.map((r) => ({
    id: idOf(r),
    label: `${tx(r, "label") || `Version ${num(r.number ?? r.version)}`} · ${words(tx(r, "status"))}`,
  }));
  const diff = rowsIn(cmp.data, "changes", "differences", "diff");
  return (
    <div className="space-y-4">
      <Aside>
        Each time the paper changes, make a new version. Only an approved version can be exported
        for printing; a withdrawn version can never be used.
      </Aside>
      <Panel title="Paper versions">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No version has been made yet."
              title={(r) => tx(r, "label") || `Version ${num(r.number ?? r.version)}`}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "Made", v: stampOf(r.createdAt) },
                { k: "Approved", v: stampOf(r.approvedAt) },
                { k: "Questions", v: String(num(r.questionCount ?? r.questions) || "") },
                { k: "Marks", v: String(num(r.totalMarks) || "") },
              ]}
              actions={(r) => (
                <>
                  {!r.approvedAt && str(r.status) !== "withdrawn" && (
                    <Go
                      busy={act.busy}
                      onClick={() =>
                        act.run(
                          `${EX}/versions/${idOf(r)}/approve`,
                          "POST",
                          undefined,
                          "Version approved.",
                        )
                      }
                    >
                      Approve
                    </Go>
                  )}
                  {str(r.status) !== "withdrawn" && (
                    <TwoStep
                      danger
                      label="Withdraw"
                      sure="Yes, withdraw it"
                      onYes={() =>
                        act.run(
                          `${EX}/versions/${idOf(r)}/withdraw`,
                          "POST",
                          undefined,
                          "Version withdrawn.",
                        )
                      }
                    />
                  )}
                </>
              )}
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
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Make a new version"
          note="Takes a copy of the paper as it is now."
          submit="Make the version"
          busy={act.busy}
          onSubmit={async () => {
            if (
              await act.run(
                `${EX}/assessments/${id}/versions`,
                "POST",
                { label: label.trim() || null },
                "Version made.",
              )
            )
              setLabel("");
          }}
        >
          <Field
            label="Label (optional)"
            value={label}
            onChange={setLabel}
            max={80}
            placeholder="e.g. After moderation"
          />
        </FormCard>
        <Pane title="Compare two versions">
          <Select label="Earlier" value={a} onChange={setA} none="Choose…" options={opts} />
          <Select label="Later" value={b} onChange={setB} none="Choose…" options={opts} />
          <Go
            quiet
            busy={cmp.busy}
            disabled={!a || !b || a === b}
            onClick={() => cmp.call(`${EX}/versions/${a}/compare/${b}`)}
          >
            Compare
          </Go>
          {cmp.err && (
            <p role="alert" className="text-sm text-red-700">
              {cmp.err}
            </p>
          )}
          {cmp.data !== null &&
            (diff.length ? (
              <ul className="space-y-1 text-sm">
                {diff.map((d, i) => (
                  <li key={i} className="border border-line p-2">
                    {clip(tx(d, "summary", "change", "prompt") || JSON.stringify(d), 200)}
                  </li>
                ))}
              </ul>
            ) : (
              <FactList data={cmp.data} />
            ))}
        </Pane>
      </div>
    </div>
  );
}

const DOCS = [
  { id: "paper", label: "Question paper" },
  { id: "marking_scheme", label: "Marking scheme" },
  { id: "answer_key", label: "Answer key" },
  { id: "script_scan_ref", label: "Script scan reference" },
  { id: "moderation_note", label: "Moderation note" },
];
function Documents({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/assessments/${id}/documents`, [id]);
  const [kind, setKind] = useState("marking_scheme");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [open, setOpen] = useState("");
  const doc = useGet<unknown>(open ? `${EX}/documents/${open}` : null, [open]);
  const act = useAction(q.reload);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Exam documents"
        note="Kept under the assessment. Every time one is opened, the opening is recorded."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rowsIn(q.data, "documents", "items")}
              empty="No documents stored."
              title={(r) => str(r.title)}
              status={() => ""}
              meta={(r) => [
                { k: "Kind", v: words(tx(r, "kind")) },
                { k: "Stored", v: stampOf(r.createdAt) },
              ]}
              actions={(r) => (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                >
                  {open === idOf(r) ? "Close" : "Open"}
                </button>
              )}
              body={(r) =>
                open === idOf(r) ? (
                  <Loaded q={doc}>
                    {(d) => (
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-line bg-cream/40 p-2 text-xs">
                        {str(rec(d).body) || "(empty)"}
                      </pre>
                    )}
                  </Loaded>
                ) : null
              }
            />
          )}
        </Loaded>
      </Panel>
      <FormCard
        title="Store a document"
        submit="Store it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={title.trim().length < 3 || !body.trim()}
        onSubmit={async () => {
          if (
            await act.run(
              `${EX}/assessments/${id}/documents`,
              "POST",
              { kind, title: title.trim(), body },
              "Document stored.",
            )
          ) {
            setTitle("");
            setBody("");
          }
        }}
      >
        <Select label="Kind" value={kind} onChange={setKind} options={DOCS} />
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <Field label="Text" area rows={8} value={body} onChange={setBody} max={200000} />
      </FormCard>
    </div>
  );
}

function Archive({ id }: { id: string }) {
  const all = useGet<unknown>(`${EX}/archives`);
  const [hold, setHold] = useState("");
  const ver = useCall<unknown>();
  const act = useAction(all.reload);
  const rows = rowsIn(all.data, "archives", "items");
  const v = rec(ver.data);
  return (
    <div className="space-y-4">
      <Aside>
        Archiving seals the exam's papers, scripts and marks so they cannot be changed. A legal hold
        keeps them until a chosen date even after the usual retention ends.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Archive this assessment"
          submit="Archive it"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          danger
          onSubmit={() =>
            act.run(
              `${EX}/assessments/${id}/archive`,
              "POST",
              { legalHoldUntil: iso(hold) },
              "Assessment archived.",
            )
          }
        >
          <DateTimeField label="Legal hold until (optional)" value={hold} onChange={setHold} />
          <p className="text-xs text-ink/60">This cannot be undone.</p>
        </FormCard>
        <Pane
          title="Is the archive intact?"
          note="Re-checks the seal on this assessment's archive."
        >
          <Go
            quiet
            busy={ver.busy}
            onClick={() => ver.call(`${EX}/assessments/${id}/archive/verify`)}
          >
            Verify the archive
          </Go>
          {ver.err && (
            <p role="alert" className="text-sm text-red-700">
              {ver.err}
            </p>
          )}
          {ver.data !== null && (
            <>
              <Result
                ok={v.valid === true || v.intact === true || v.ok === true}
                yes="The archive is intact"
                no="The archive does not match its seal"
              />
              <FactList data={ver.data} />
            </>
          )}
        </Pane>
      </div>
      <Panel title="All archives">
        <Loaded q={all}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing has been archived."
              title={(r) => tx(r, "title", "assessmentTitle", "name")}
              status={() => ""}
              meta={(r) => [
                { k: "Archived", v: stampOf(r.archivedAt ?? r.createdAt) },
                { k: "Held until", v: stampOf(r.legalHoldUntil) },
              ]}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

function Snapshots() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const q = useGet<unknown>(course ? `${EX}/courses/${course}/snapshots` : null, [course]);
  const [label, setLabel] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const cmp = useCall<unknown>();
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "snapshots", "items");
  const opts = rows.map((r) => ({
    id: idOf(r),
    label: `${tx(r, "label")} · ${stampOf(r.createdAt)}`,
  }));
  return (
    <Panel
      title="Course snapshots"
      note="A snapshot freezes a course's structure at a moment, so you can show later exactly what learners were taught for an exam."
    >
      <Choose1 label="Course" value={course} onChange={setCourse} options={courses.options} wide />
      {course && (
        <>
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={rows}
                empty="No snapshots yet."
                title={(r) => tx(r, "label")}
                status={() => ""}
                meta={(r) => [{ k: "Taken", v: stampOf(r.createdAt) }]}
              />
            )}
          </Loaded>
          <div className="flex flex-wrap items-end gap-3">
            <Field
              label="Label"
              value={label}
              onChange={setLabel}
              max={80}
              placeholder="e.g. Before the March exam"
            />
            <Go
              busy={act.busy}
              disabled={label.trim().length < 2}
              onClick={async () => {
                if (
                  await act.run(
                    `${EX}/courses/${course}/snapshots`,
                    "POST",
                    { label: label.trim() },
                    "Snapshot taken.",
                  )
                )
                  setLabel("");
              }}
            >
              Take a snapshot
            </Go>
          </div>
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Earlier" value={a} onChange={setA} none="Choose…" options={opts} />
            <Select label="Later" value={b} onChange={setB} none="Choose…" options={opts} />
          </div>
          <Go
            quiet
            busy={cmp.busy}
            disabled={!a || !b || a === b}
            onClick={() => cmp.call(`${EX}/snapshots/${a}/compare/${b}`)}
          >
            See what changed
          </Go>
          {cmp.err && (
            <p role="alert" className="text-sm text-red-700">
              {cmp.err}
            </p>
          )}
          {cmp.data !== null && <FactList data={cmp.data} />}
        </>
      )}
    </Panel>
  );
}

export default function ExPapers({
  assessmentId,
  setAssessmentId,
}: {
  assessmentId: string;
  setAssessmentId: (v: string) => void;
}) {
  const [part, setPart] = useState("versions");
  return (
    <div className="space-y-5">
      <AssessmentScope value={assessmentId} onChange={setAssessmentId}>
        {(id) => (
          <>
            <Select
              label="Work on"
              value={part}
              onChange={setPart}
              options={[
                { id: "versions", label: "Paper versions" },
                { id: "documents", label: "Documents" },
                { id: "archive", label: "Archive" },
              ]}
            />
            {part === "versions" && <Versions id={id} />}
            {part === "documents" && <Documents id={id} />}
            {part === "archive" && <Archive id={id} />}
          </>
        )}
      </AssessmentScope>
      <Block title="Courses">
        <Snapshots />
      </Block>
      <Banner tone="neutral">
        Printing and exporting a paper is done from the exam export request, which needs an approved
        version.
      </Banner>
    </div>
  );
}
