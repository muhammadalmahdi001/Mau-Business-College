// B2 APP-005 — answer admissions' requests for missing information.
// Routes called: GET /registry-b2-applicant/me/applications/:id/info-requests, POST /registry-b2-applicant/me/info-items/:id/answer
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { WithApplication } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Item = {
  id: string;
  kind: string;
  label: string;
  detail: string | null;
  status: string;
  response: string | null;
  reviewNote: string | null;
};
type Req = {
  id: string;
  note: string | null;
  dueAt: string | null;
  status: string;
  overdue: boolean;
  items: Item[];
};
type Doc = { category: string; label: string; status: string; documentId?: string | null };

export default function ApplicantInfoRequestsScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Information admissions asked for"
        intro="Reply to each item. Admissions will tell you if they need anything more."
      />
      <WithApplication>{(app) => <Requests id={app.id} />}</WithApplication>
    </div>
  );
}

function Requests({ id }: { id: string }) {
  const q = useGet<Req[]>(`${BASE}/me/applications/${id}/info-requests`, [id]);
  return (
    <Loaded q={q} empty={<Empty>Nothing has been asked of you.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Nothing has been asked of you.</Empty>
        ) : (
          <div className="space-y-4">
            {rows.map((r) => (
              <section key={r.id} className="space-y-2 border border-line bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-medium">
                    {r.dueAt ? `Reply by ${day(r.dueAt)}` : "Reply when you can"}
                  </h2>
                  <ToneBadge
                    text={
                      r.overdue
                        ? "Overdue"
                        : r.status === "open"
                          ? "Waiting for you"
                          : r.status === "answered"
                            ? "Sent"
                            : "Finished"
                    }
                    tone={r.overdue ? "danger" : r.status === "open" ? "warn" : "ok"}
                  />
                </div>
                {r.note && <p className="text-sm text-ink/80">{r.note}</p>}
                {r.items.map((i) => (
                  <ItemForm
                    key={i.id}
                    item={i}
                    appId={id}
                    open={r.status === "open"}
                    onDone={q.reload}
                  />
                ))}
              </section>
            ))}
          </div>
        )
      }
    </Loaded>
  );
}

function ItemForm({
  item,
  appId,
  open,
  onDone,
}: {
  item: Item;
  appId: string;
  open: boolean;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [docId, setDocId] = useState("");
  const docs = useGet<{
    rows: Doc[];
    files: { id: string; originalName: string | null; category: string }[];
  }>(item.kind === "document" ? `${BASE}/me/applications/${appId}/documents` : null, [appId]);
  const act = useAction(onDone);
  const canAnswer = open && (item.status === "open" || item.status === "rejected");
  return (
    <div className="border-t border-line pt-2 text-sm">
      <p className="font-medium">
        {item.label}{" "}
        <span className="text-xs font-normal text-ink/60">
          (
          {item.kind === "document"
            ? "a document"
            : item.kind === "field"
              ? "a detail"
              : "a question"}
          )
        </span>
      </p>
      {item.detail && <p className="text-xs text-ink/70">{item.detail}</p>}
      {item.reviewNote && item.status === "rejected" && (
        <Banner tone="danger" title="Admissions needs a bit more">
          {item.reviewNote}
        </Banner>
      )}
      {item.status === "answered" && (
        <p className="text-xs text-ink/70">
          You replied{item.response ? `: ${item.response}` : " with a document"}. Admissions will
          check it.
        </p>
      )}
      {item.status === "accepted" && <p className="text-xs text-green-800">Accepted. Thank you.</p>}
      {canAnswer && (
        <div className="mt-2 space-y-2">
          {item.kind === "document" ? (
            <Loaded q={docs}>
              {(d) => {
                const ids = d.files;
                return ids.length ? (
                  <label className="block text-sm">
                    Which uploaded file answers this?
                    <select
                      className="input mt-1 w-full"
                      value={docId}
                      onChange={(e) => setDocId(e.target.value)}
                    >
                      <option value="">Choose a file</option>
                      {ids.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.originalName ?? f.category}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="text-xs text-ink/70">
                    Upload the document from the Admissions page first, then choose it here.
                  </p>
                );
              }}
            </Loaded>
          ) : (
            <Field label="Your answer" value={text} onChange={setText} area rows={2} max={2000} />
          )}
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/me/info-items/${item.id}/answer`,
                "POST",
                item.kind === "document" ? { documentId: docId } : { response: text },
                "Sent to admissions.",
              )
            }
          >
            {act.busy ? "Sending…" : "Send"}
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </div>
  );
}
