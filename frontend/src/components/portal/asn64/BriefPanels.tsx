// A64 ASN — what learners are told about an assignment: its learning objectives and the files and links that come with it.
// Real routes (under /registry-assignments): GET|PUT /assignments/:id/objectives, GET|POST /assignments/:id/attachments, DELETE /attachments/:id.
import { useEffect, useState } from "react";
import { uploadAssignmentFile } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field } from "../ui56";
import { TwoStep } from "../ui56";
import { Banner, Empty, Segmented, asArr, str, type Rec } from "../ui57";
import { ItemList, Panel } from "../ui59";
import { FormCard, RowGrid } from "../ui60";
import { NeedAssignment, useBump, type StaffPick } from "./asnShared";
import { A } from "./asnRoutes";

const MAX_OBJECTIVES = 12;

export function ObjectivesPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Objectives tell learners what they should be able to do after finishing the work. Write each
        one as something a learner can show, such as “Explain how a fault is isolated”. You can list
        up to {MAX_OBJECTIVES}.
      </Banner>
      <NeedAssignment pick={pick}>
        {(a) => <ObjectivesEditor key={a.id} id={a.id} title={a.title} />}
      </NeedAssignment>
    </div>
  );
}

function ObjectivesEditor({ id, title }: { id: string; title: string }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getAssignmentsObjectives(id), [n]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [loadedFor, setLoadedFor] = useState("");
  const act = useAction(bump);

  useEffect(() => {
    if (q.data === null) return;
    const items = Array.isArray(q.data)
      ? (q.data as Rec[])
      : asArr<Rec>(q.data, "items", "objectives");
    setRows(items.map((o) => ({ text: str(o.text), outcomeCode: str(o.outcomeCode ?? o.code) })));
    setLoadedFor(`${id}-${n}`);
  }, [q.data, id, n]);

  const filled = rows.filter((r) => (r.text ?? "").trim());
  const tooLong = filled.find((r) => r.text.length > 400);
  const badCode = filled.find((r) => (r.outcomeCode ?? "").length > 30);
  const problem =
    filled.length === 0
      ? "Write at least one objective."
      : tooLong
        ? "An objective is longer than 400 letters. Shorten it."
        : badCode
          ? "An outcome code is longer than 30 letters."
          : filled.length > MAX_OBJECTIVES
            ? `Keep to ${MAX_OBJECTIVES} objectives.`
            : "";

  return (
    <Loaded q={q}>
      {() => (
        <FormCard
          title={`Learning objectives for “${title}”`}
          submit="Save the objectives"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem || loadedFor === ""}
          note="Saving replaces the whole list, so what you see here is what learners will see."
          onSubmit={() =>
            act.run(
              A.putAssignmentsObjectives(id),
              "PUT",
              {
                items: filled.map((r) => ({
                  text: r.text.trim(),
                  outcomeCode: (r.outcomeCode ?? "").trim() || null,
                })),
              },
              "Objectives saved.",
            )
          }
        >
          {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
          <RowGrid
            label="Objectives"
            columns={[
              {
                key: "text",
                head: "Learners will be able to…",
                width: "w-2/3",
                placeholder: "Explain, build, measure, compare…",
              },
              { key: "outcomeCode", head: "Outcome code (if any)", placeholder: "e.g. LO2" },
            ]}
            rows={rows}
            onChange={setRows}
            blank={{ text: "", outcomeCode: "" }}
            max={MAX_OBJECTIVES}
            addLabel="Add an objective"
          />
        </FormCard>
      )}
    </Loaded>
  );
}

type Kind = "link" | "file";

export function AttachmentsPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Attach the brief, a data sheet, a template or a useful web page. Learners see these on the
        assignment page.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <AttachmentList key={a.id} id={a.id} />}</NeedAssignment>
    </div>
  );
}

function AttachmentList({ id }: { id: string }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getAssignmentsAttachments(id), [n]);
  const act = useAction(bump);
  const [kind, setKind] = useState<Kind>("link");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [sent, setSent] = useState<{ id: string; name: string } | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [upErr, setUpErr] = useState("");

  const linkOk = /^https?:\/\/\S+\.\S+/i.test(url.trim());
  const problem = !name.trim()
    ? "Give the attachment a name learners will recognise."
    : name.length > 160
      ? "The name is longer than 160 letters."
      : kind === "link" && !linkOk
        ? "Type a full web address starting with http:// or https://."
        : kind === "file" && !sent
          ? "Choose a file and wait for it to finish sending."
          : "";

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setUpErr("");
    setPct(0);
    try {
      const up = await uploadAssignmentFile(id, file, setPct);
      setSent({ id: up.id, name: up.name });
      if (!name.trim()) setName(up.name.slice(0, 160));
    } catch (e) {
      setUpErr((e as Error).message || "The file could not be sent.");
      setSent(null);
    } finally {
      setPct(null);
    }
  }

  const rows = Array.isArray(q.data)
    ? (q.data as Rec[])
    : asArr<Rec>(q.data, "items", "attachments");

  return (
    <div className="space-y-4">
      <Panel title="Attached now">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing is attached yet."
              title={(r) => str(r.name, "Attachment")}
              status={(r) => (str(r.kind) === "link" ? "Web link" : "File")}
              meta={(r) => [...(str(r.kind) === "link" ? [{ k: "Address", v: str(r.ref) }] : [])]}
              actions={(r) => (
                <TwoStep
                  label="Remove"
                  sure="Yes, remove it"
                  danger
                  onYes={() =>
                    void act.run(
                      A.deleteAttachments(str(r.id)),
                      "DELETE",
                      undefined,
                      "Attachment removed.",
                    )
                  }
                />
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

      <FormCard
        title="Add an attachment"
        submit="Attach it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            A.postAssignmentsAttachments(id),
            "POST",
            { kind, name: name.trim(), ref: kind === "link" ? url.trim() : sent?.id },
            "Attached.",
          );
          if (ok) {
            setName("");
            setUrl("");
            setSent(null);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Attach is off because: {problem}</p>}
        <Segmented<Kind>
          name="attachment-kind"
          value={kind}
          onChange={setKind}
          options={[
            { id: "link", label: "A web link" },
            { id: "file", label: "A file from this device" },
          ]}
        />
        <Field label="Name learners will see" value={name} onChange={setName} max={160} />
        {kind === "link" ? (
          <Field
            label="Web address"
            value={url}
            onChange={setUrl}
            placeholder="https://"
            hint="Opens in a new tab for learners."
          />
        ) : (
          <div className="space-y-1">
            <label className="block text-sm font-medium">
              File
              <input
                type="file"
                className="mt-1 block min-h-[44px] w-full text-sm"
                disabled={pct !== null}
                onChange={(e) => void chooseFile(e.target.files?.[0])}
              />
            </label>
            {pct !== null && (
              <p role="status" className="text-xs text-ink/70">
                Sending… {pct}%
              </p>
            )}
            {upErr && (
              <p role="alert" className="text-sm text-red-700">
                {upErr}
              </p>
            )}
            {sent && <p className="text-xs text-green-800">Ready: {sent.name}</p>}
          </div>
        )}
      </FormCard>
    </div>
  );
}

/** Read-only view for learners: what the trainer attached to the assignment. */
export function LearnerBrief({ assignmentId }: { assignmentId: string }) {
  const obj = useGet<unknown>(A.getAssignmentsObjectives(assignmentId), [assignmentId]);
  const att = useGet<unknown>(A.getAssignmentsAttachments(assignmentId), [assignmentId]);
  const objectives = Array.isArray(obj.data)
    ? (obj.data as Rec[])
    : asArr<Rec>(obj.data, "items", "objectives");
  const files = Array.isArray(att.data)
    ? (att.data as Rec[])
    : asArr<Rec>(att.data, "items", "attachments");
  return (
    <div className="space-y-4">
      <Panel title="What this work is meant to show">
        <Loaded q={obj}>
          {() =>
            objectives.length === 0 ? (
              <Empty>Your trainer has not listed objectives for this assignment.</Empty>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                {objectives.map((o, i) => (
                  <li key={i}>
                    {str(o.text)}
                    {str(o.outcomeCode ?? o.code) && (
                      <span className="ml-2 rounded bg-sand px-1.5 py-0.5 text-xs">
                        {str(o.outcomeCode ?? o.code)}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )
          }
        </Loaded>
      </Panel>
      <Panel title="Files and links that come with it">
        <Loaded q={att}>
          {() =>
            files.length === 0 ? (
              <Empty>Nothing is attached to this assignment.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {files.map((f, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>{str(f.name)}</span>
                    {str(f.kind) === "link" ? (
                      <a
                        className="min-h-[44px] underline"
                        href={str(f.ref)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open the link
                      </a>
                    ) : (
                      <span className="text-xs text-ink/60">
                        File — open it from the assignment page
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Panel>
    </div>
  );
}
