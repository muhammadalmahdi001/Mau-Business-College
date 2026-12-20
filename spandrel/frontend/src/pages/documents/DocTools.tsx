import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtNum, fmtPct, saveBlob, titleCase } from "../../lib/format";
import { CLASSIFICATIONS, LANGUAGES } from "../../lib/labels";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  CopyButton,
  Details,
  Empty,
  KV,
  Progress,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  TagInput,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { Donut, Histogram } from "../../ui/viz";
import { Prose } from "../../ui/Prose";
import { ResultView } from "../../ui/ResultView";

const langOpts = LANGUAGES.map(([v, l]) => ({ value: v, label: l }));

/* ───── Summarise, ask, translate, rewrite ───── */
export function AiTools({ id, doc }: { id: string; doc: any }) {
  const [mode, setMode] = useState("summary");
  return (
    <div className="col gap-lg">
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: "summary", label: "Summarise" },
          { value: "ask", label: "Ask a question" },
          { value: "translate", label: "Translate" },
          { value: "rewrite", label: "Rewrite" },
        ]}
      />
      {mode === "summary" && <Summary id={id} />}
      {mode === "ask" && <Ask id={id} />}
      {mode === "translate" && <Translate id={id} doc={doc} />}
      {mode === "rewrite" && <Rewrite id={id} />}
    </div>
  );
}

function Summary({ id }: { id: string }) {
  const [style, setStyle] = useState("tldr");
  const [length, setLength] = useState("medium");
  const [method, setMethod] = useState("auto");
  const [lang, setLang] = useState("");
  const [section, setSection] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const struct = useAsync(() => api.get<any>(`/doc/documents/${id}/structure`), [id]);
  const run = useAction(
    async (refresh?: boolean) =>
      setRes(
        await api.post(`/doc/documents/${id}/summary`, {
          style,
          length,
          method,
          language: lang || undefined,
          section: section || undefined,
          refresh,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="split">
      <Card title="Summary options">
        <div className="col gap">
          <Select
            label="Style"
            value={style}
            onChange={setStyle}
            options={[
              { value: "tldr", label: "Short overview" },
              { value: "bullets", label: "Key points" },
              { value: "executive", label: "Executive summary" },
              { value: "abstract", label: "Abstract" },
              { value: "plain", label: "In plain language" },
            ]}
          />
          <Select
            label="Length"
            value={length}
            onChange={setLength}
            options={[
              { value: "short", label: "Short" },
              { value: "medium", label: "Medium" },
              { value: "long", label: "Long" },
            ]}
          />
          <Select
            label="Method"
            hint="Extractive uses sentences straight from the document and needs no AI model."
            value={method}
            onChange={setMethod}
            options={[
              { value: "auto", label: "Automatic" },
              { value: "extractive", label: "Pick key sentences" },
              { value: "abstractive", label: "Write in new words" },
            ]}
          />
          <Select
            label="Write it in"
            placeholder="Same language as the document"
            value={lang}
            onChange={setLang}
            options={langOpts}
          />
          <Select
            label="Only this part"
            placeholder="The whole document"
            value={section}
            onChange={setSection}
            options={(struct.data?.headings || []).map((h: any) => ({
              value: h.text,
              label: `${"  ".repeat(Math.max(0, h.level - 1))}${h.text}`,
            }))}
          />
          <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
            Summarise
          </Button>
        </div>
      </Card>
      <Card
        title="Summary"
        actions={
          res && (
            <div className="row gap-sm">
              <CopyButton text={res.summary || ""} />
              <Button size="xs" variant="ghost" onClick={() => run.run(true)}>
                Redo
              </Button>
            </div>
          )
        }
      >
        {!res ? (
          <Empty title="No summary yet">Choose options and press Summarise.</Empty>
        ) : (
          <div className="col gap">
            <Prose text={res.summary || ""} />
            {!!res.key_points?.length && (
              <div>
                <div className="field-label">Key points</div>
                <ul>
                  {res.key_points.map((k: string, i: number) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              </div>
            )}
            {res.method && (
              <div className="muted small">
                {res.method === "extractive"
                  ? "Built from the document's own sentences."
                  : "Written by an AI model and checked against the document."}
                {res.cached ? " Saved earlier result." : ""}
              </div>
            )}
            {!!res.unsupported?.length && (
              <Alert kind="warn" title="Some statements could not be matched to the document">
                {res.unsupported.join(" · ")}
              </Alert>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function Ask({ id }: { id: string }) {
  const sugg = useAsync(() => api.get<string[]>(`/doc/documents/${id}/suggested-questions`), [id]);
  const [q, setQ] = useState("");
  const [lang, setLang] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async (text?: string) => {
      const question = text ?? q;
      setQ(question);
      setRes(await api.post(`/doc/documents/${id}/ask`, { question, language: lang || undefined }));
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Ask this document" sub="Answers come only from this document, with the exact passage quoted.">
        <div className="col gap">
          <div className="row" style={{ alignItems: "flex-end" }}>
            <TextInput
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && q.trim().length > 2 && run.run()}
              placeholder="What does it say about…?"
              style={{ flex: 1, minWidth: 260 }}
            />
            <Select value={lang} onChange={setLang} placeholder="Answer in…" options={langOpts} />
            <Button variant="primary" loading={run.busy} disabled={q.trim().length < 3} onClick={() => run.run()}>
              Ask
            </Button>
          </div>
          <AsyncView state={sugg}>
            {(s) =>
              s.length ? (
                <div className="row wrap gap-sm">
                  <span className="muted small">Try:</span>
                  {s.slice(0, 6).map((x) => (
                    <button key={x} className="chip" onClick={() => run.run(x)}>
                      {x}
                    </button>
                  ))}
                </div>
              ) : null
            }
          </AsyncView>
        </div>
      </Card>
      {res && (
        <Card
          title={res.answerable ? "Answer" : "Not found in this document"}
          actions={
            res.grounded === false ? (
              <Badge kind="warn">Could not be verified</Badge>
            ) : res.answerable ? (
              <Badge kind="ok" dot>
                Quoted from the document
              </Badge>
            ) : undefined
          }
        >
          <Prose text={res.answer || ""} />
          {!!res.citations?.length && (
            <div className="col gap-sm mt">
              <div className="field-label">Where it says so</div>
              {res.citations.map((c: any, i: number) => (
                <div key={i} className="cite-card">
                  <div className="muted small">
                    {[c.section, c.page != null && `page ${c.page}`].filter(Boolean).join(" · ") ||
                      `Passage ${c.passage}`}
                  </div>
                  {c.quote && <div className="mt-sm">“{c.quote}”</div>}
                </div>
              ))}
            </div>
          )}
          {!!res.issues?.length && (
            <Alert kind="warn" title="Problems found while checking">
              {res.issues.join(" · ")}
            </Alert>
          )}
        </Card>
      )}
    </div>
  );
}

function Translate({ id, doc }: { id: string; doc: any }) {
  const [target, setTarget] = useState("sw");
  const [save, setSave] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () => {
      const r = await api.post<any>(`/doc/documents/${id}/translate`, { target, save });
      setRes(r);
      if (r.saved_as) toast.ok("Saved as a new document");
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Translate this document"
        sub={`Currently ${LANGUAGES.find(([v]) => v === doc.language)?.[1] || "unknown language"}. Numbers, dates, names and codes are protected so they come out unchanged.`}
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select label="Translate into" value={target} onChange={setTarget} options={langOpts} />
          <Check checked={save} onChange={setSave}>
            Save the translation as a new document
          </Check>
          <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
            Translate
          </Button>
        </div>
      </Card>
      {res && (
        <Card
          title="Translation"
          actions={
            <div className="row gap-sm">
              {res.numbers_preserved === false ? (
                <Badge kind="warn">Check the numbers</Badge>
              ) : (
                <Badge kind="ok" dot>
                  Numbers preserved
                </Badge>
              )}
              <CopyButton text={res.translation} />
              {res.saved_as && (
                <a className="btn sm" href={`/documents/${res.saved_as}`}>
                  Open saved copy
                </a>
              )}
            </div>
          }
        >
          {!!res.numbers_missing?.length && (
            <Alert kind="warn" title="These figures may have changed">
              {res.numbers_missing.join(", ")}
            </Alert>
          )}
          {!!res.problems?.length && <Alert kind="warn">{res.problems.join(" · ")}</Alert>}
          <div className="reader" style={{ maxHeight: 480, overflowY: "auto" }}>
            {res.translation}
          </div>
        </Card>
      )}
    </div>
  );
}

const REWRITE_MODES = [
  { value: "proofread", label: "Proofread — fix mistakes only" },
  { value: "simplify", label: "Simplify — plain words" },
  { value: "formal", label: "Make more formal" },
  { value: "concise", label: "Make shorter" },
  { value: "expand", label: "Expand with more detail" },
  { value: "bullets", label: "Turn into bullet points" },
  { value: "audience", label: "Rewrite for a specific audience" },
];
function Rewrite({ id }: { id: string }) {
  const [src, setSrc] = useState("document");
  const [text, setText] = useState("");
  const [mode, setMode] = useState("proofread");
  const [ratio, setRatio] = useState(60);
  const [aud, setAud] = useState("");
  const [section, setSection] = useState("");
  const struct = useAsync(() => api.get<any>(`/doc/documents/${id}/structure`), [id]);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () =>
      setRes(
        await api.post("/doc/rewrite", {
          ...(src === "text" ? { text } : { document_id: id, section: section || undefined }),
          mode,
          ratio: mode === "concise" ? ratio : undefined,
          audience: mode === "audience" ? aud : undefined,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Rewrite" sub="Edits wording without changing facts. Every figure is checked afterwards.">
        <div className="col gap">
          <Segmented
            value={src}
            onChange={setSrc}
            options={[
              { value: "document", label: "From this document" },
              { value: "text", label: "Paste text" },
            ]}
          />
          {src === "text" ? (
            <TextArea label="Text" tall value={text} onChange={(e) => setText(e.target.value)} />
          ) : (
            <Select
              label="Part of the document"
              placeholder="The whole document"
              value={section}
              onChange={setSection}
              options={(struct.data?.headings || []).map((h: any) => ({ value: h.text, label: h.text }))}
            />
          )}
          <Select label="What should change?" value={mode} onChange={setMode} options={REWRITE_MODES} />
          {mode === "concise" && (
            <div>
              <div className="field-label">Keep about {ratio}% of the length</div>
              <input
                type="range"
                min={20}
                max={90}
                value={ratio}
                onChange={(e) => setRatio(Number(e.target.value))}
                style={{ width: "100%" }}
              />
            </div>
          )}
          {mode === "audience" && (
            <TextInput
              label="Audience"
              value={aud}
              onChange={(e) => setAud(e.target.value)}
              placeholder="First-year students, parents, the board…"
            />
          )}
          <div>
            <Button
              variant="primary"
              loading={run.busy}
              disabled={src === "text" && !text.trim()}
              onClick={() => run.run()}
            >
              Rewrite
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <>
          <div className="grid g4">
            <Stat label="Words before" value={res.stats?.words_before} />
            <Stat label="Words after" value={res.stats?.words_after} />
            <Stat label="Reading ease before" value={fmtNum(res.readability?.before?.flesch_reading_ease, 0)} />
            <Stat label="Reading ease after" value={fmtNum(res.readability?.after?.flesch_reading_ease, 0)} />
          </div>
          {res.preservation &&
            (res.preservation.ok ? (
              <Alert kind="ok" title="Every figure was kept">
                {res.preservation.figures_checked} figures were checked.
              </Alert>
            ) : (
              <Alert kind="warn" title="Some figures changed">
                {(res.preservation.figures_lost || []).join(", ")}
              </Alert>
            ))}
          <div className="grid g2">
            {res.original && (
              <Card title="Before">
                <div className="reader">{res.original}</div>
              </Card>
            )}
            <Card title="After" actions={<CopyButton text={res.rewritten} />}>
              <div className="reader">{res.rewritten}</div>
            </Card>
          </div>
          {!!res.notes?.length && (
            <Card title="What was changed">
              <ul>
                {res.notes.map((n: string, i: number) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/* ───── Quality, consistency, completeness, classification, metadata ───── */
const SEV: Record<string, string> = { error: "bad", warning: "warn", info: "" };
export function Analysis({ id }: { id: string }) {
  const [sev, setSev] = useState("info");
  const q = useAsync(() => api.get<any>(`/doc/documents/${id}/quality`, { min_severity: sev }), [id, sev]);
  const c = useAsync(() => api.get<any>(`/doc/documents/${id}/consistency`), [id]);
  const meta = useAsync(() => api.get<any>(`/doc/documents/${id}/metadata`), [id]);
  const [part, setPart] = useState("quality");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "quality", label: "Writing quality" },
          { value: "consistency", label: "Consistency" },
          { value: "complete", label: "Completeness" },
          { value: "type", label: "Type & sensitivity" },
          { value: "meta", label: "Properties" },
        ]}
      />
      {part === "quality" && (
        <AsyncView state={q}>
          {(d) => (
            <>
              <div className="grid g4">
                <Stat
                  label="Grade"
                  value={d.grade}
                  detail={`Score ${fmtNum(d.score, 0)} out of 100`}
                  kind={d.score >= 80 ? "ok" : d.score >= 60 ? "warn" : "bad"}
                />
                <Stat
                  label="Reading ease"
                  value={fmtNum(d.readability?.flesch_reading_ease, 0)}
                  detail="Higher is easier. 60 to 70 suits most readers."
                />
                <Stat label="School grade level" value={fmtNum(d.readability?.fk_grade, 1)} />
                <Stat label="Average sentence" value={`${fmtNum(d.readability?.avg_sentence_words, 1)} words`} />
              </div>
              <Card
                title="Issues found"
                actions={
                  <Select
                    size="sm"
                    value={sev}
                    onChange={setSev}
                    options={[
                      { value: "info", label: "Everything" },
                      { value: "warning", label: "Warnings and errors" },
                      { value: "error", label: "Errors only" },
                    ]}
                  />
                }
              >
                <div className="row wrap gap-sm mb">
                  {Object.entries<number>(d.counts || {})
                    .filter(([, n]) => n)
                    .map(([k, n]) => (
                      <Badge key={k}>
                        {titleCase(k.replace(/_/g, " "))}: {n}
                      </Badge>
                    ))}
                </div>
                <Table
                  compact
                  rows={(d.findings || []).slice(0, 200) as any[]}
                  empty="No issues at this level."
                  cols={[
                    {
                      key: "s",
                      head: "Level",
                      render: (r: any) => <Badge kind={SEV[r.severity]}>{titleCase(r.severity)}</Badge>,
                    },
                    { key: "k", head: "Issue", render: (r: any) => titleCase(String(r.kind).replace(/_/g, " ")) },
                    {
                      key: "m",
                      head: "Detail",
                      render: (r: any) => (
                        <>
                          {r.message}
                          {r.excerpt && <div className="muted small mono">…{r.excerpt}…</div>}
                        </>
                      ),
                    },
                  ]}
                />
              </Card>
            </>
          )}
        </AsyncView>
      )}
      {part === "consistency" && (
        <AsyncView state={c}>
          {(d) => (
            <>
              {d.consistent ? (
                <Alert kind="ok" title="No inconsistencies found" />
              ) : (
                <Alert kind="warn" title={`${d.errors} errors and ${d.warnings} warnings`}>
                  Terms, numbers and references that disagree with themselves.
                </Alert>
              )}
              <Card>
                <Table
                  compact
                  rows={(d.findings || []) as any[]}
                  empty="Nothing to report."
                  cols={[
                    {
                      key: "s",
                      head: "Level",
                      render: (r: any) => <Badge kind={SEV[r.severity]}>{titleCase(r.severity)}</Badge>,
                    },
                    { key: "k", head: "Issue", render: (r: any) => titleCase(String(r.kind).replace(/_/g, " ")) },
                    { key: "m", head: "Detail", render: (r: any) => r.message },
                  ]}
                />
              </Card>
            </>
          )}
        </AsyncView>
      )}
      {part === "complete" && <Completeness id={id} />}
      {part === "type" && <Classify id={id} />}
      {part === "meta" && (
        <AsyncView state={meta}>
          {(d) => (
            <div className="grid g2">
              <Card title="Statistics">
                <KV
                  items={[
                    ["Words", fmtNum(d.stats?.words, 0)],
                    ["Characters", fmtNum(d.stats?.characters, 0)],
                    [
                      "Reading time",
                      d.stats?.reading_minutes != null ? `${fmtNum(d.stats.reading_minutes, 0)} minutes` : undefined,
                    ],
                    ["Language", d.stats?.language && titleCase(d.stats.language)],
                    ["Pages", d.stats?.pages],
                  ]}
                />
              </Card>
              <Card title="Privacy and hidden content">
                {(d.privacy_flags || []).length || (d.anomalies || []).length ? (
                  <ul>
                    {[...(d.privacy_flags || []), ...(d.anomalies || [])].map((x: any, i: number) => (
                      <li key={i}>{typeof x === "string" ? x : x.message || JSON.stringify(x)}</li>
                    ))}
                  </ul>
                ) : (
                  <Alert kind="ok" title="Nothing sensitive found in the file's properties" />
                )}
              </Card>
              {Object.entries<any>(d.properties || {}).some(([, v]) => v && Object.keys(v).length) && (
                <Card title="Embedded properties" className="span2">
                  <ResultView data={d.properties} />
                </Card>
              )}
            </div>
          )}
        </AsyncView>
      )}
    </div>
  );
}

function Completeness({ id }: { id: string }) {
  const lists = useAsync(() => api.get<any[]>("/doc/checklists"), []);
  const [name, setName] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const [nn, setNn] = useState("");
  const [nt, setNt] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const run = useAction(
    async () => setRes(await api.post(`/doc/documents/${id}/completeness`, { checklist: name || undefined })),
    { onError: toast.fail },
  );
  const create = useAction(
    async () => {
      await api.post("/doc/checklists", {
        name: nn,
        title: nt,
        items: items.map((i) => ({ id: i.toLowerCase().replace(/\W+/g, "_"), label: i, required: true })),
      });
      toast.ok("Checklist saved");
      setNn("");
      setNt("");
      setItems([]);
      lists.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Is anything missing?"
        sub="Check the document against a checklist of required parts. Leave it on automatic to let Spandrel guess the document type."
      >
        <div className="row" style={{ alignItems: "flex-end" }}>
          <Select
            label="Checklist"
            placeholder="Choose automatically"
            value={name}
            onChange={setName}
            options={(lists.data || []).map((l) => ({ value: l.name, label: `${l.title} (${l.items} parts)` }))}
          />
          <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
            Check
          </Button>
        </div>
      </Card>
      {res && (
        <Card
          title={res.checklist}
          actions={<Badge kind={res.complete ? "ok" : "warn"}>{fmtPct(res.score, 0, true)} complete</Badge>}
        >
          <Table
            compact
            rows={res.items as any[]}
            cols={[
              { key: "l", head: "Part", render: (r: any) => <b>{r.label}</b> },
              { key: "r", head: "Needed", render: (r: any) => (r.required ? "Required" : "Optional") },
              {
                key: "s",
                head: "Found",
                render: (r: any) => (
                  <StatusBadge
                    status={r.status === "present" ? "ok" : r.status === "thin" ? "warn" : "failed"}
                    label={r.status === "present" ? "Present" : r.status === "thin" ? "Too brief" : "Missing"}
                  />
                ),
              },
            ]}
          />
        </Card>
      )}
      <Details summary="Create your own checklist">
        <div className="col gap mt">
          <div className="grid g2">
            <TextInput label="Short name" value={nn} onChange={(e) => setNn(e.target.value)} />
            <TextInput label="Title" value={nt} onChange={(e) => setNt(e.target.value)} />
          </div>
          <TagInput label="Required parts" value={items} onChange={setItems} placeholder="Add a part and press Enter" />
          <div>
            <Button
              disabled={!nn.trim() || !nt.trim() || !items.length}
              loading={create.busy}
              onClick={() => create.run()}
            >
              Save checklist
            </Button>
          </div>
        </div>
      </Details>
    </div>
  );
}

function Classify({ id }: { id: string }) {
  const [useModel, setUseModel] = useState(false);
  const [apply, setApply] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () => {
      const r = await api.post<any>(`/doc/documents/${id}/classify`, { use_model: useModel, apply });
      setRes(r);
      if (apply) toast.ok("Label and access level updated");
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="What kind of document is this?"
        sub="Detects the type and recommends how sensitive it is, based on personal data found inside."
      >
        <div className="col gap">
          <Check checked={useModel} onChange={setUseModel}>
            Use an AI model for a second opinion
          </Check>
          <Check checked={apply} onChange={setApply}>
            Apply the result to this document
          </Check>
          <div>
            <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
              Classify
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <div className="grid g2">
          <Card title="Document type">
            <div className="row gap">
              <Donut value={(res.type?.confidence || 0) * 100} label="sure" />
              <div>
                <h3>{titleCase(res.type?.label)}</h3>
                <div className="muted small">
                  Found by {res.type?.method === "rules" ? "reading its layout and wording" : res.type?.method}
                </div>
                {!!res.type?.alternatives?.length && (
                  <div className="muted small mt-sm">
                    Could also be: {res.type.alternatives.map((a: any) => titleCase(a.label || a)).join(", ")}
                  </div>
                )}
              </div>
            </div>
          </Card>
          <Card
            title="Sensitivity"
            actions={res.sensitivity?.would_raise && <Badge kind="warn">Should be raised</Badge>}
          >
            <KV
              items={[
                ["Currently", titleCase(res.sensitivity?.current)],
                ["Recommended", titleCase(res.sensitivity?.recommended)],
              ]}
            />
            {Object.entries<number>(res.sensitivity?.counts || {}).filter(([, n]) => n).length > 0 && (
              <div className="row wrap gap-sm mt">
                {Object.entries<number>(res.sensitivity.counts)
                  .filter(([, n]) => n)
                  .map(([k, n]) => (
                    <Badge key={k} kind="warn">
                      {n} {titleCase(k.replace(/_/g, " "))}
                    </Badge>
                  ))}
              </div>
            )}
            {(res.sensitivity?.reasons || []).map((r: any, i: number) => (
              <div key={i} className="muted small mt-sm">
                {typeof r === "string" ? r : r.reason || r.message || JSON.stringify(r)}
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}

/* ───── Extraction and entities ───── */
export function Extraction({ id }: { id: string }) {
  const [part, setPart] = useState("fields");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "fields", label: "Pull out fields" },
          { value: "entities", label: "People, places, dates" },
        ]}
      />
      {part === "fields" ? <Fields id={id} /> : <Entities id={id} />}
    </div>
  );
}
function Fields({ id }: { id: string }) {
  const templates = useAsync(() => api.get<any[]>("/doc/templates"), []);
  const [tpl, setTpl] = useState("");
  const [useModel, setUseModel] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const [nn, setNn] = useState("");
  const [fields, setFields] = useState<string[]>([]);
  const run = useAction(
    async () => setRes(await api.post(`/doc/documents/${id}/extract`, { template: tpl, use_model: useModel })),
    { onError: toast.fail },
  );
  const create = useAction(
    async () => {
      await api.post("/doc/templates", {
        name: nn,
        fields: fields.map((f) => ({ name: f.toLowerCase().replace(/\W+/g, "_"), label: f })),
      });
      toast.ok("Template saved");
      setNn("");
      setFields([]);
      templates.reload();
    },
    { onError: toast.fail },
  );
  const exportCsv = () => {
    if (!res?.fields) return;
    const rows = Object.entries<any>(res.fields);
    const csv =
      "Field,Value\n" + rows.map(([k, v]) => `"${k}","${String(v?.value ?? v).replace(/"/g, '""')}"`).join("\n");
    saveBlob(new Blob([csv], { type: "text/csv" }), "extracted-fields.csv");
  };
  return (
    <div className="col gap-lg">
      <Card
        title="Extract fields"
        sub="Pull structured details such as invoice numbers, totals, dates and parties into a clean list."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="Template"
            placeholder="Choose what to look for"
            value={tpl}
            onChange={setTpl}
            options={(templates.data || []).map((t) => ({
              value: t.name,
              label: `${titleCase(t.name.replace(/_/g, " "))} (${t.fields.length} fields)`,
            }))}
          />
          <Check checked={useModel} onChange={setUseModel}>
            Use an AI model for hard cases
          </Check>
          <Button variant="primary" loading={run.busy} disabled={!tpl} onClick={() => run.run()}>
            Extract
          </Button>
        </div>
      </Card>
      {res && (
        <Card
          title="Extracted"
          actions={
            <Button size="xs" onClick={exportCsv}>
              Download CSV
            </Button>
          }
        >
          {!!res.required_missing?.length && (
            <Alert kind="warn" title="Required fields not found">
              {res.required_missing.map((f: string) => titleCase(f.replace(/_/g, " "))).join(", ")}
            </Alert>
          )}
          <Table
            compact
            rows={Object.entries<any>(res.fields || {})}
            rowKey={([k]) => k}
            cols={[
              { key: "k", head: "Field", render: ([k]) => <b>{titleCase(k.replace(/_/g, " "))}</b> },
              {
                key: "v",
                head: "Value",
                render: ([, v]) =>
                  typeof v === "object" && v !== null ? String(v.value ?? JSON.stringify(v)) : String(v),
              },
              {
                key: "c",
                head: "Confidence",
                num: true,
                render: ([, v]) =>
                  typeof v === "object" && v?.confidence != null ? fmtPct(v.confidence, 0, true) : "",
              },
            ]}
          />
          {res.table && (
            <Details summary="Table found">
              <pre className="code">{JSON.stringify(res.table, null, 2)}</pre>
            </Details>
          )}
        </Card>
      )}
      <Details summary="Create your own template">
        <div className="col gap mt">
          <TextInput label="Name" value={nn} onChange={(e) => setNn(e.target.value)} />
          <TagInput
            label="Fields to look for"
            value={fields}
            onChange={setFields}
            placeholder="Add a field and press Enter"
          />
          <div>
            <Button
              disabled={nn.trim().length < 2 || !fields.length}
              loading={create.busy}
              onClick={() => create.run()}
            >
              Save template
            </Button>
          </div>
        </div>
      </Details>
    </div>
  );
}
function Entities({ id }: { id: string }) {
  const [useModel, setUseModel] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(async () => setRes(await api.post(`/doc/documents/${id}/entities`, { use_model: useModel })), {
    onError: toast.fail,
  });
  const rel = useAsync(() => api.get<any>(`/doc/documents/${id}/entities/relations`), [id, res]);
  return (
    <div className="col gap-lg">
      <Card title="Find names, organisations, dates and amounts">
        <div className="row">
          <Check checked={useModel} onChange={setUseModel}>
            Use an AI model as well
          </Check>
          <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
            Find
          </Button>
        </div>
      </Card>
      {res && (
        <Card title={`${res.count} found`}>
          <div className="row wrap gap-sm mb">
            {Object.entries<number>(res.by_type || {}).map(([k, n]) => (
              <Badge key={k}>
                {titleCase(k.replace(/_/g, " "))}: {n}
              </Badge>
            ))}
          </div>
          <Table
            compact
            rows={(res.entities || []) as any[]}
            cols={[
              { key: "n", head: "Name", render: (r: any) => <b>{r.name}</b> },
              { key: "t", head: "Kind", render: (r: any) => titleCase(r.type.replace(/_/g, " ")) },
              { key: "c", head: "Mentions", num: true, render: (r: any) => r.count },
              { key: "f", head: "Sure", num: true, render: (r: any) => fmtPct(r.confidence, 0, true) },
            ]}
          />
        </Card>
      )}
      {res && (
        <AsyncView state={rel}>
          {(r) =>
            (r.relations || r).length ? (
              <Card title="How they relate">
                <ResultView data={r} />
              </Card>
            ) : null
          }
        </AsyncView>
      )}
    </div>
  );
}
