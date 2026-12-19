// A65 CDK — Credentials, documents, knowledge sources. Real routes: POST /credentials/transcripts/:studentId, POST /credentials/certificates/:studentId,
// GET /credentials/certificates/:studentId/history, GET /credentials/transcripts/:studentId/history, PATCH /credentials/transcripts/:documentId/revoke,
// PATCH /credentials/certificates/:documentId/revoke, GET|POST /documents/, GET /documents/mine, POST /documents/:id/new-version,
// GET|POST /knowledge-base/sources, GET|DELETE /knowledge-base/sources/:id, POST /knowledge-base/sources/:id/reindex, POST /knowledge-base/sources/search,
// GET|PATCH /knowledge-base/embedding-config.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, FactList, TextFile, nice, useUnitOptions } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { apiFetch } from "../../../lib/api";
import { CR } from "./credentialsRoutes";
import { DC } from "./documentsRoutes";
import { KB } from "./knowledge-baseRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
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

export function IssueCredentialsPanel() {
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const certs = useGet<unknown>(stu ? CR.getCertificatesHistory(stu.id) : null, [stu?.id, n]);
  const trans = useGet<unknown>(stu ? CR.getTranscriptsHistory(stu.id) : null, [stu?.id, n]);
  const [why, setWhy] = useState<Record<string, string>>({});
  const [revoking, setRevoking] = useState("");
  const table = (kind: "transcript" | "certificate", q: ReturnType<typeof useGet<unknown>>) => {
    const rows = rowsOf(q.data);
    return (
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No {kind} has been issued to this learner.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.documentId);
                const revoked = !!r.revoked;
                const reason = (why[id] ?? "").trim();
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        Version {num(r.version) || 1} · {id.slice(0, 10)}
                      </span>
                      <span className="flex items-center gap-2">
                        <StatusPill status={revoked ? "Revoked" : "Valid"} />
                        {r.authentic === false && <StatusPill status="Failed check" />}
                      </span>
                    </div>
                    <p className="text-xs text-ink/60">
                      Issued {stamp(str(r.issuedAt ?? r.createdAt))}
                      {revoked ? ` · revoked: ${str(r.revokedReason)}` : ""}
                    </p>
                    {!revoked &&
                      (revoking === id ? (
                        <div className="mt-2 space-y-2">
                          <Field
                            label="Why is it being withdrawn?"
                            value={why[id] ?? ""}
                            onChange={(v) => setWhy({ ...why, [id]: v })}
                            area
                            hint="Recorded in the audit trail. The document stays on file, marked invalid."
                          />
                          {reason.length < 3 && (
                            <p className="text-xs text-ink/60">
                              Withdrawing is off because: give a reason of at least 3 characters.
                            </p>
                          )}
                          <div className="flex gap-2">
                            <TwoStep
                              label="Withdraw it"
                              sure="Yes, withdraw"
                              danger
                              disabled={reason.length < 3}
                              onYes={async () => {
                                if (
                                  await act.run(
                                    kind === "transcript"
                                      ? CR.patchTranscriptsRevoke(id)
                                      : CR.patchCertificatesRevoke(id),
                                    "PATCH",
                                    { reason },
                                    "Withdrawn.",
                                  )
                                )
                                  setRevoking("");
                              }}
                            />
                            <Go quiet onClick={() => setRevoking("")}>
                              Cancel
                            </Go>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2">
                          <Go quiet danger onClick={() => setRevoking(id)}>
                            Withdraw this {kind}…
                          </Go>
                        </div>
                      ))}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    );
  };
  return (
    <div className="space-y-4">
      <StudentFinder value={stu} onChange={setStu} />
      <Status act={act} />
      {!stu ? (
        <Empty>Choose a learner to see and issue their documents.</Empty>
      ) : (
        <>
          <Banner>
            A learner with an unpaid-fees hold cannot be issued a document, and a certificate needs
            a graduated learner with no live certificate already.
          </Banner>
          <Section title="Transcripts">
            <div className="mb-2">
              <TwoStep
                label="Issue a new transcript"
                sure="Yes, issue it"
                onYes={() =>
                  void act.run(CR.postTranscripts(stu.id), "POST", {}, "Transcript issued.")
                }
              />
            </div>
            {table("transcript", trans)}
          </Section>
          <Section title="Certificates">
            <div className="mb-2">
              <TwoStep
                label="Issue the certificate"
                sure="Yes, issue it"
                onYes={() =>
                  void act.run(CR.postCertificates(stu.id), "POST", {}, "Certificate issued.")
                }
              />
            </div>
            {table("certificate", certs)}
          </Section>
        </>
      )}
    </div>
  );
}

const CATS = [
  { id: "id_document", label: "Identity document" },
  { id: "certificate", label: "Certificate" },
  { id: "policy", label: "Policy" },
  { id: "moU", label: "Memorandum of understanding" },
  { id: "evidence", label: "Evidence" },
];
const isUrl = (s: string) => {
  try {
    return /^https?:$/.test(new URL(s).protocol);
  } catch {
    return false;
  }
};

export function DocumentRegisterPanel({ staff }: { staff: boolean }) {
  const [n, setN] = useState(0);
  const [cat, setCat] = useState("");
  const q = useGet<unknown>(staff ? `${DC.getRoot}${cat ? `?category=${cat}` : ""}` : DC.getMine, [
    staff,
    cat,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({ category: "evidence", url: "" });
  const [ver, setVer] = useState<{ id: string; url: string } | null>(null);
  const rows = rowsOf(q.data);
  const bad = !isUrl(f.url.trim())
    ? "Paste the full web address of the file (starting with https://)."
    : "";
  const vBad = ver && !isUrl(ver.url.trim()) ? "Paste the full web address of the new file." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      {staff && (
        <Choose1 label="Show only" value={cat} onChange={setCat} options={CATS} none="Every kind" />
      )}
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No document has been recorded.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((d) => (
                <li key={str(d.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {nice(str(d.category))} · version {num(d.version) || 1}
                    </span>
                    <span className="text-xs text-ink/60">
                      {dayOnly(str(d.updatedAt ?? d.createdAt))}
                    </span>
                  </div>
                  {isUrl(str(d.fileUrl)) && (
                    <a
                      className="text-xs text-brand underline"
                      href={str(d.fileUrl)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open the file
                    </a>
                  )}
                  {ver?.id === str(d.id) ? (
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Address of the new version"
                        value={ver.url}
                        onChange={(v) => setVer({ id: ver.id, url: v })}
                      />
                      {vBad && <p className="text-xs text-ink/60">Saving is off because: {vBad}</p>}
                      <div className="flex gap-2">
                        <Go
                          busy={act.busy}
                          disabled={!!vBad}
                          onClick={async () => {
                            if (
                              await act.run(
                                DC.postNewVersion(ver.id),
                                "POST",
                                { fileUrl: ver.url.trim() },
                                "New version recorded.",
                              )
                            )
                              setVer(null);
                          }}
                        >
                          Save version
                        </Go>
                        <Go quiet onClick={() => setVer(null)}>
                          Cancel
                        </Go>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2">
                      <Go quiet onClick={() => setVer({ id: str(d.id), url: "" })}>
                        Replace with a new version
                      </Go>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Record a document"
        submit="Record it"
        busy={act.busy}
        disabled={!!bad}
        onSubmit={async () => {
          if (
            await act.run(
              DC.postRoot,
              "POST",
              { category: f.category, fileUrl: f.url.trim() },
              "Document recorded.",
            )
          )
            setF({ ...f, url: "" });
        }}
      >
        <p className="text-xs text-ink/60">
          This records where an uploaded file lives; the file itself is stored where you uploaded
          it.
        </p>
        {bad && f.url && <p className="text-xs text-ink/60">Recording is off because: {bad}</p>}
        <Select
          label="Kind of document"
          value={f.category}
          onChange={(v) => setF({ ...f, category: v })}
          options={CATS}
        />
        <Field label="File address" value={f.url} onChange={(v) => setF({ ...f, url: v })} />
      </FormCard>
    </div>
  );
}

const readB64 = (file: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => no(new Error("The file could not be read."));
    r.readAsDataURL(file);
  });

export function KnowledgeSourcesPanel() {
  const units = useUnitOptions();
  const [n, setN] = useState(0);
  const [unit, setUnit] = useState("");
  const [status, setStatus] = useState("");
  const q = useGet<unknown>(
    `${KB.getSources}?${[unit && `unitId=${unit}`, status && `status=${status}`].filter(Boolean).join("&")}`,
    [unit, status, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const detail = useGet<unknown>(open ? KB.getSourcesById(open) : null, [open]);
  const [f, setF] = useState({ title: "", unitId: "", type: "text", text: "" });
  const [pdf, setPdf] = useState<File | null>(null);
  const [fileErr, setFileErr] = useState("");
  const rows = rowsOf(q.data);
  const problem =
    f.title.trim().length < 2
      ? "Give the source a title."
      : f.type === "pdf"
        ? pdf
          ? ""
          : "Choose the PDF file."
        : f.text.trim()
          ? ""
          : "Paste the text or choose a file.";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Choose1
          label="Unit"
          value={unit}
          onChange={setUnit}
          options={units.options}
          none="Every unit"
        />
        <Select
          label="State"
          value={status}
          onChange={setStatus}
          options={[
            { id: "", label: "Any" },
            { id: "ready", label: "Ready" },
            { id: "processing", label: "Processing" },
            { id: "failed", label: "Failed" },
          ]}
        />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No source has been added.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((s) => (
                <li key={str(s.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{str(s.title)}</span>
                    <StatusPill status={str(s.status) || "processing"} />
                  </div>
                  <p className="text-xs text-ink/60">
                    {nice(str(s.sourceType))} · {num(s.chunkCount)} passages · {num(s.charCount)}{" "}
                    characters · {str(rec(s.unit).code)}
                  </p>
                  {str(s.errorMessage) && (
                    <p className="text-xs text-red-700">{str(s.errorMessage)}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Go quiet onClick={() => setOpen(open === str(s.id) ? "" : str(s.id))}>
                      {open === str(s.id) ? "Hide details" : "Details"}
                    </Go>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          KB.postSourcesReindex(str(s.id)),
                          "POST",
                          {},
                          "Re-reading started.",
                        )
                      }
                    >
                      Read it again
                    </Go>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove it"
                      danger
                      onYes={() =>
                        void act.run(
                          KB.deleteSources(str(s.id)),
                          "DELETE",
                          undefined,
                          "Source removed.",
                        )
                      }
                    />
                  </div>
                  {open === str(s.id) && (
                    <div className="mt-2">
                      <Loaded q={detail}>
                        {() => <FactList data={detail.data} skip={["content", "chunks", "id"]} />}
                      </Loaded>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Add a source for the assistant to learn from"
        submit="Add source"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          try {
            const content = f.type === "pdf" ? await readB64(pdf as File) : f.text;
            if (
              await act.run(
                KB.postSources,
                "POST",
                {
                  title: f.title.trim(),
                  unitId: f.unitId || undefined,
                  sourceType: f.type,
                  content,
                },
                "Source added; it is being read.",
              )
            ) {
              setF({ title: "", unitId: "", type: "text", text: "" });
              setPdf(null);
            }
          } catch (e) {
            setFileErr((e as Error).message);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        {fileErr && (
          <p role="alert" className="text-xs text-red-700">
            {fileErr}
          </p>
        )}
        <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} />
        <Choose1
          label="Unit (optional)"
          value={f.unitId}
          onChange={(v) => setF({ ...f, unitId: v })}
          options={units.options}
          none="Not tied to a unit"
        />
        <Segmented
          name="kb-type"
          value={f.type}
          onChange={(v) => setF({ ...f, type: v })}
          options={[
            { id: "text", label: "Plain text" },
            { id: "markdown", label: "Markdown" },
            { id: "pdf", label: "PDF" },
          ]}
        />
        {f.type === "pdf" ? (
          <div>
            <label className="block text-sm font-medium" htmlFor="kb-pdf">
              PDF file
            </label>
            <input
              id="kb-pdf"
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                setFileErr("");
                const x = e.target.files?.[0] ?? null;
                setPdf(x && x.size > 1_300_000 ? null : x);
                if (x && x.size > 1_300_000)
                  setFileErr("That file is too large (limit about 1.3 MB).");
              }}
            />
          </div>
        ) : (
          <>
            <TextFile
              label="Or read it from a file"
              accept=".txt,.md"
              onText={(t, name) =>
                setF((p) => ({ ...p, text: t, title: p.title || name.replace(/\.[^.]+$/, "") }))
              }
            />
            <Field label="Text" value={f.text} onChange={(v) => setF({ ...f, text: v })} area />
          </>
        )}
      </FormCard>
    </div>
  );
}

export function KnowledgeSearchPanel() {
  const units = useUnitOptions();
  const [f, setF] = useState({ query: "", unitId: "" });
  const [res, setRes] = useState<Rec[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const bad = f.query.trim().length < 2 ? "Type at least 2 characters to search." : "";
  return (
    <div className="space-y-3">
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <FormCard
        title="Search what the assistant knows"
        submit="Search"
        busy={busy}
        disabled={!!bad}
        onSubmit={async () => {
          setBusy(true);
          setErr("");
          try {
            const r = await apiFetch(KB.postSourcesSearch, {
              method: "POST",
              body: JSON.stringify({
                query: f.query.trim(),
                unitId: f.unitId || undefined,
                limit: 10,
              }),
            });
            setRes(rowsOf(r, "results", "matches", "rows"));
          } catch (e) {
            setErr((e as Error).message || "The search did not work.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {bad && <p className="text-xs text-ink/60">Searching is off because: {bad}</p>}
        <Field
          label="What are you looking for?"
          value={f.query}
          onChange={(v) => setF({ ...f, query: v })}
        />
        <Choose1
          label="Unit"
          value={f.unitId}
          onChange={(v) => setF({ ...f, unitId: v })}
          options={units.options}
          none="Every unit"
        />
      </FormCard>
      {res &&
        (res.length === 0 ? (
          <Empty>Nothing matched.</Empty>
        ) : (
          <ul className="space-y-2 text-sm">
            {res.map((r, i) => (
              <li key={i} className="rounded border border-line bg-white p-2">
                <div className="font-medium">{str(r.title ?? rec(r.source).title)}</div>
                <p className="text-xs">{str(r.text ?? r.content ?? r.snippet).slice(0, 400)}</p>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

export function EmbeddingConfigPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(KB.getEmbeddingConfig, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState<{ provider: string; modelId: string; notes: string } | null>(null);
  const c = rec(q.data);
  const cur = f ?? {
    provider: str(c.provider) || "local-tfidf",
    modelId: str(c.modelId),
    notes: str(c.notes),
  };
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally items={[{ k: "In use", v: nice(str(c.provider) || "local-tfidf") }]} />
            <FormCard
              title="How sources are indexed"
              submit="Save"
              busy={act.busy}
              disabled={!f}
              onSubmit={async () => {
                if (
                  await act.run(
                    KB.patchEmbeddingConfig,
                    "PATCH",
                    {
                      provider: cur.provider,
                      modelId: cur.modelId.trim() || undefined,
                      notes: cur.notes.trim() || undefined,
                    },
                    "Saved.",
                  )
                )
                  setF(null);
              }}
            >
              {!f && (
                <p className="text-xs text-ink/60">
                  Saving is off because nothing has been changed.
                </p>
              )}
              <Select
                label="Method"
                value={cur.provider}
                onChange={(v) => setF({ ...cur, provider: v })}
                options={[
                  { id: "local-tfidf", label: "Built in (no outside service)" },
                  { id: "openai", label: "OpenAI embeddings" },
                ]}
              />
              {cur.provider === "openai" && (
                <Field
                  label="Model"
                  value={cur.modelId}
                  onChange={(v) => setF({ ...cur, modelId: v })}
                />
              )}
              <Field
                label="Notes"
                value={cur.notes}
                onChange={(v) => setF({ ...cur, notes: v })}
                area
              />
            </FormCard>
          </div>
        )}
      </Loaded>
    </div>
  );
}
