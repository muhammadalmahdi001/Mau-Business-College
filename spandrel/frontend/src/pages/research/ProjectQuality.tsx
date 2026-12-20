import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDate, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Empty,
  NumberInput,
  Segmented,
  Select,
  Table,
  TagInput,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { parseNums } from "./ResearchMethods";

/* ───── Appraisal ───── */
const ANS: Record<string, string> = { yes: "Yes", no: "No", unclear: "Unclear" };
export function Appraisal({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const [part, setPart] = useState("sources");
  const lists = useAsync(() => api.get<any[]>("/res/appraisal/checklists"), []);
  const src = useAsync(() => api.get<any[]>(`/res/projects/${pid}/sources`), [pid]);
  const apps = useAsync(() => api.get<any[]>(`/res/projects/${pid}/appraisals`), [pid]);
  const cert = useAsync(() => api.get<any>(`/res/projects/${pid}/certainty`), [pid], part === "certainty");
  const [sid, setSid] = useState("");
  const [ck, setCk] = useState("");
  const [text, setText] = useState("");
  const [pr, setPr] = useState<any>(null);
  const run = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/sources/${sid}/appraise`, { checklist: ck || undefined });
      toast.ok("Appraised");
      apps.reload();
    },
    { onError: toast.fail },
  );
  const override = useAction(
    async (a: any, item: string, answer: string) => {
      await api.put(`/res/projects/${pid}/sources/${a.source_id || a.source}/appraisal/${item}`, {
        checklist: a.checklist,
        answer,
      });
      apps.reload();
    },
    { onError: toast.fail },
  );
  const prisma = useAction(async () => setPr(await api.post("/res/appraisal/prisma", { text })), {
    onError: toast.fail,
  });
  const name = (id: string) => (src.data || []).find((s) => s.id === id || s.cite_key === id)?.title || id;
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "sources", label: "Quality of each source" },
          { value: "certainty", label: "Strength of the evidence" },
          { value: "prisma", label: "Review reporting check" },
        ]}
      />
      {part === "sources" && (
        <>
          {canEdit && (
            <Card
              title="Appraise a source"
              sub="The right checklist is picked from the study design. You can override any answer."
            >
              <div className="row wrap" style={{ alignItems: "flex-end" }}>
                <Select
                  label="Source"
                  placeholder="Choose"
                  value={sid}
                  onChange={setSid}
                  options={(src.data || []).map((s) => ({ value: s.id, label: s.title }))}
                />
                <Select
                  label="Checklist"
                  value={ck}
                  onChange={setCk}
                  placeholder="Choose automatically"
                  options={[
                    { value: "", label: "Choose automatically" },
                    ...(lists.data || []).map((l) => ({ value: l.name, label: l.title })),
                  ]}
                />
                <Button variant="primary" loading={run.busy} disabled={!sid} onClick={() => run.run()}>
                  Appraise
                </Button>
              </div>
            </Card>
          )}
          <AsyncView state={apps}>
            {(rows) =>
              rows.length ? (
                <div className="col gap">
                  {rows.map((a: any, i) => (
                    <Card
                      key={a.id || i}
                      title={name(a.source_id || a.source)}
                      sub={a.title || titleCase(String(a.checklist || ""))}
                      actions={
                        a.rating || a.overall ? (
                          <Badge
                            kind={
                              /low|high_risk|poor/i.test(String(a.rating || a.overall))
                                ? "bad"
                                : /high|good|low_risk/i.test(String(a.rating || a.overall))
                                  ? "ok"
                                  : "warn"
                            }
                          >
                            {titleCase(String(a.rating || a.overall).replace(/_/g, " "))}
                          </Badge>
                        ) : undefined
                      }
                    >
                      <Table
                        compact
                        rows={Object.entries(a.items || {}).map(([id, v]: any) => ({ id, ...v }))}
                        rowKey={(r: any) => r.id}
                        cols={[
                          {
                            key: "q",
                            head: "Question",
                            render: (r: any) => (
                              <>
                                {r.question || titleCase(r.id.replace(/_/g, " "))}
                                {r.evidence?.quote && (
                                  <div className="muted small" style={{ fontStyle: "italic" }}>
                                    “{r.evidence.quote}”
                                  </div>
                                )}
                              </>
                            ),
                          },
                          {
                            key: "a",
                            head: "Answer",
                            render: (r: any) =>
                              canEdit ? (
                                <Select
                                  size="sm"
                                  value={r.answer}
                                  onChange={(v) => override.run(a, r.id, v)}
                                  options={Object.entries(ANS).map(([value, label]) => ({ value, label }))}
                                />
                              ) : (
                                ANS[r.answer] || r.answer
                              ),
                          },
                        ]}
                      />
                    </Card>
                  ))}
                </div>
              ) : (
                <Empty title="No appraisals yet" />
              )
            }
          </AsyncView>
        </>
      )}
      {part === "certainty" && (
        <AsyncView state={cert}>
          {(d) => (
            <Card title="How much can you trust the body of evidence?">
              <ResultView data={d} />
            </Card>
          )}
        </AsyncView>
      )}
      {part === "prisma" && (
        <div className="grid g2" style={{ alignItems: "start" }}>
          <Card
            title="Systematic review reporting"
            sub="Paste your review. It is checked against the PRISMA reporting items."
          >
            <div className="col gap">
              <TextArea tall value={text} onChange={(e) => setText(e.target.value)} />
              <div>
                <Button
                  variant="primary"
                  loading={prisma.busy}
                  disabled={text.trim().length < 50}
                  onClick={() => prisma.run()}
                >
                  Check
                </Button>
              </div>
            </div>
          </Card>
          <Card title="Result">{pr ? <ResultView data={pr} /> : <Empty title="Nothing checked yet" />}</Card>
        </div>
      )}
    </div>
  );
}

/* ───── Integrity ───── */
export function Integrity({ pid }: { pid: string }) {
  const toast = useToast();
  const [part, setPart] = useState("similarity");
  const docs = useAsync(() => api.get<any[]>(`/res/projects/${pid}/documents`), [pid]);
  const [docId, setDocId] = useState("");
  const [text, setText] = useState("");
  const [kb, setKb] = useState(true);
  const [sim, setSim] = useState<any>(null);
  const [lookup, setLookup] = useState(false);
  const [refs, setRefs] = useState<any>(null);
  const decl = useAsync(
    () => api.get<any>(`/res/projects/${pid}/integrity/declaration`),
    [pid],
    part === "declaration",
  );
  const [st, setSt] = useState("");
  const [stRes, setStRes] = useState<any>(null);
  const [g, setG] = useState({ mean: "", n: "", decimals: "2", items: "1" });
  const [gr, setGr] = useState<any>(null);
  const [dg, setDg] = useState("");
  const [dr, setDr] = useState<any>(null);
  const [rep, setRep] = useState<any>(null);
  const similarity = useAction(
    async () =>
      setSim(
        await api.post(`/res/projects/${pid}/integrity/similarity`, {
          document_id: docId || undefined,
          text: docId ? undefined : text,
          include_knowledge: kb,
        }),
      ),
    { onError: toast.fail },
  );
  const references = useAction(
    async () => setRefs(await api.post(`/res/projects/${pid}/integrity/references`, { lookup })),
    { onError: toast.fail },
  );
  const stats = useAction(async () => setStRes(await api.post("/res/integrity/statistics", { text: st })), {
    onError: toast.fail,
  });
  const grim = useAction(
    async () =>
      setGr(
        await api.post("/res/integrity/grim", {
          mean: Number(g.mean),
          n: Number(g.n),
          decimals: Number(g.decimals),
          items: Number(g.items),
        }),
      ),
    { onError: toast.fail },
  );
  const digits = useAction(
    async () => {
      const v = parseNums(dg);
      if (!v) throw new Error("Enter numbers only.");
      setDr(await api.post("/res/integrity/digits", { values: v }));
    },
    { onError: toast.fail },
  );
  const report = useAction(
    async () => setRep(await api.post(`/res/projects/${pid}/integrity/report`, { document_id: docId || undefined })),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "similarity", label: "Similarity to other work" },
          { value: "references", label: "Reference check" },
          { value: "numbers", label: "Reported numbers" },
          { value: "declaration", label: "Declaration" },
          { value: "report", label: "Full integrity report" },
        ]}
      />
      {part === "similarity" && (
        <div className="grid g2" style={{ alignItems: "start" }}>
          <Card
            title="Has this text been copied?"
            sub="Compares against your own sources and, optionally, the college knowledge base."
          >
            <div className="col gap">
              <Select
                label="Check a draft"
                placeholder="Or paste text below"
                value={docId}
                onChange={setDocId}
                options={[
                  { value: "", label: "Paste text instead" },
                  ...(docs.data || []).map((d) => ({ value: d.id, label: d.title })),
                ]}
              />
              {!docId && <TextArea tall value={text} onChange={(e) => setText(e.target.value)} />}
              <Check checked={kb} onChange={setKb}>
                Include the college knowledge base
              </Check>
              <div>
                <Button
                  variant="primary"
                  loading={similarity.busy}
                  disabled={!docId && text.trim().length < 40}
                  onClick={() => similarity.run()}
                >
                  Check
                </Button>
              </div>
            </div>
          </Card>
          <Card title="Result">
            {sim ? (
              <ResultView data={sim} />
            ) : (
              <Empty title="Nothing checked yet">
                Matches are shown with the passage and where it came from. A match is not proof of copying; quotes and
                common phrases also match.
              </Empty>
            )}
          </Card>
        </div>
      )}
      {part === "references" && (
        <Card
          title="Do the references stand up?"
          sub="Looks for references that are incomplete, duplicated, retracted or that you cite but never list."
        >
          <div className="row" style={{ alignItems: "center" }}>
            <Check checked={lookup} onChange={setLookup}>
              Verify DOIs online
            </Check>
            <Button variant="primary" loading={references.busy} onClick={() => references.run()}>
              Check references
            </Button>
          </div>
          {refs && (
            <div className="mt">
              <ResultView data={refs} />
            </div>
          )}
        </Card>
      )}
      {part === "numbers" && (
        <div className="grid g2" style={{ alignItems: "start" }}>
          <Card
            title="Do the statistics add up?"
            sub="Paste text containing reported results such as “t(28) = 2.41, p = .02”. Each is recomputed."
          >
            <div className="col gap">
              <TextArea tall value={st} onChange={(e) => setSt(e.target.value)} />
              <div>
                <Button
                  variant="primary"
                  loading={stats.busy}
                  disabled={st.trim().length < 10}
                  onClick={() => stats.run()}
                >
                  Recompute
                </Button>
              </div>
              {stRes && <ResultView data={stRes} />}
            </div>
          </Card>
          <div className="col gap">
            <Card
              title="Is this average possible?"
              sub="For whole-number scales, only certain averages can occur for a given sample size."
            >
              <div className="grid g2">
                <TextInput label="Mean" value={g.mean} onChange={(e) => setG({ ...g, mean: e.target.value })} />
                <TextInput label="Sample size" value={g.n} onChange={(e) => setG({ ...g, n: e.target.value })} />
                <TextInput
                  label="Decimals reported"
                  value={g.decimals}
                  onChange={(e) => setG({ ...g, decimals: e.target.value })}
                />
                <TextInput
                  label="Items in the scale"
                  value={g.items}
                  onChange={(e) => setG({ ...g, items: e.target.value })}
                />
              </div>
              <div className="mt">
                <Button loading={grim.busy} disabled={!g.mean || !g.n} onClick={() => grim.run()}>
                  Check
                </Button>
              </div>
              {gr && (
                <div className="mt">
                  <ResultView data={gr} />
                </div>
              )}
            </Card>
            <Card
              title="Do the last digits look natural?"
              sub="Fabricated data often shows unusual patterns in final digits."
            >
              <TextArea
                mono
                tall
                value={dg}
                onChange={(e) => setDg(e.target.value)}
                placeholder="Paste at least 50 raw values"
              />
              <div className="mt">
                <Button loading={digits.busy} disabled={!dg.trim()} onClick={() => digits.run()}>
                  Check
                </Button>
              </div>
              {dr && (
                <div className="mt">
                  <ResultView data={dr} />
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
      {part === "declaration" && (
        <AsyncView state={decl}>
          {(d) => (
            <Card
              title="Research integrity declaration"
              sub="A statement of what was done and checked, for your supervisor or ethics committee."
            >
              <ResultView data={d} />
            </Card>
          )}
        </AsyncView>
      )}
      {part === "report" && (
        <Card title="Integrity report" sub="Runs every check above on a draft and summarises what needs attention.">
          <div className="row" style={{ alignItems: "flex-end" }}>
            <Select
              label="Draft"
              placeholder="Latest"
              value={docId}
              onChange={setDocId}
              options={[
                { value: "", label: "Latest draft" },
                ...(docs.data || []).map((d) => ({ value: d.id, label: d.title })),
              ]}
            />
            <Button variant="primary" loading={report.busy} onClick={() => report.run()}>
              Run all checks
            </Button>
          </div>
          {rep && (
            <div className="mt">
              <ResultView data={rep} />
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/* ───── Text analysis ───── */
export function Analysis({ pid }: { pid: string }) {
  const toast = useToast();
  const [mode, setMode] = useState("document");
  const docs = useAsync(() => api.get<any[]>(`/res/projects/${pid}/documents`), [pid]);
  const [docId, setDocId] = useState("");
  const [text, setText] = useState("");
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () =>
      setRes(
        await api.post(`/res/analyze/${mode}`, {
          project_id: pid,
          document_id: docId || undefined,
          text: docId ? undefined : text,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Analyse a piece of writing">
        <div className="col gap">
          <Segmented
            value={mode}
            onChange={(v) => {
              setMode(v);
              setRes(null);
            }}
            options={[
              { value: "document", label: "Structure and readability" },
              { value: "argument", label: "Strength of argument" },
            ]}
          />
          <Select
            label="Draft"
            value={docId}
            onChange={setDocId}
            options={[
              { value: "", label: "Paste text instead" },
              ...(docs.data || []).map((d) => ({ value: d.id, label: d.title })),
            ]}
          />
          {!docId && <TextArea tall value={text} onChange={(e) => setText(e.target.value)} />}
          <div>
            <Button
              variant="primary"
              loading={run.busy}
              disabled={!docId && text.trim().length < 40}
              onClick={() => run.run()}
            >
              Analyse
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Findings">{res ? <ResultView data={res} /> : <Empty title="No analysis yet" />}</Card>
    </div>
  );
}

/* ───── Archive ───── */
export function ArchiveTab({ pid, title }: { pid: string; title: string }) {
  const toast = useToast();
  const [f, setF] = useState({
    title: `${title} (final)`,
    retention_years: 7,
    tags: [] as string[],
    hold: false,
    force: false,
  });
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () =>
      setRes(
        await api.post(`/res/projects/${pid}/archive`, {
          title: f.title,
          retention_years: f.retention_years,
          tags: f.tags,
          hold: f.hold,
          force: f.force,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card
        title="Archive this project"
        sub="Freezes sources, notes, evidence, statistics, drafts and schedule into a sealed record with a fingerprint, kept for the retention period."
      >
        <div className="col gap">
          <TextInput label="Archive name" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <NumberInput
            label="Keep for (years)"
            value={f.retention_years}
            min={1}
            max={50}
            onChange={(v) => setF({ ...f, retention_years: Number(v) })}
          />
          <TagInput label="Tags" value={f.tags} onChange={(t) => setF({ ...f, tags: t })} />
          <Check checked={f.hold} onChange={(v) => setF({ ...f, hold: v })}>
            Place on hold (never expires automatically)
          </Check>
          <Check checked={f.force} onChange={(v) => setF({ ...f, force: v })}>
            Archive even if checks find problems
          </Check>
          <div>
            <Button variant="primary" loading={run.busy} disabled={f.title.trim().length < 3} onClick={() => run.run()}>
              Archive project
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Result">
        {res ? (
          <div className="col gap">
            <Alert kind="ok" title="Archived">
              Find it under Research → Archive, where you can verify, download or restore it.
            </Alert>
            <ResultView data={res} />
          </div>
        ) : (
          <Empty title="Not archived yet">Archiving does not delete the project.</Empty>
        )}
      </Card>
    </div>
  );
}
export { fmtDate, Check as _Check, Table as _Table };
