import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtDate, fmtDateTime, fmtNum, fmtPct, titleCase, toUnix } from "../../lib/format";
import { CLASS_TONE } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Empty,
  KV,
  PageHead,
  StatusBadge,
  Table,
  Tabs,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { APPROVAL, UploadDialog } from "./Knowledge";

function DiffView({ d }: { d: any }) {
  const lines: any[] = d.diff || [];
  return (
    <div className="col gap">
      <div className="row gap wrap">
        <Badge kind="ok">{d.added_lines} lines added</Badge>
        <Badge kind="bad">{d.removed_lines} lines removed</Badge>
        <Badge>{fmtPct(d.similarity, 0, true)} the same</Badge>
        {d.truncated && <Badge kind="warn">Shortened</Badge>}
      </div>
      {lines.length ? (
        <div className="diff card tight">
          {lines.map((l, i) => {
            const s =
              typeof l === "string"
                ? l
                : `${l.op === "add" || l.type === "add" ? "+" : l.op === "del" || l.type === "remove" ? "-" : " "}${l.text ?? l.line ?? ""}`;
            const k = s.startsWith("+") ? "add" : s.startsWith("-") ? "del" : "ctx";
            return (
              <span key={i} className={k}>
                {s}
              </span>
            );
          })}
        </div>
      ) : (
        <Empty title="No differences">These versions are identical.</Empty>
      )}
    </div>
  );
}

export default function KnowledgeDoc() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const doc = useAsync(() => api.get<any>(`/knowledge/documents/${id}`), [id]);
  const versions = useAsync(() => api.get<any[]>(`/knowledge/documents/${id}/versions`), [id]);
  const [tab, setTab] = useState("text");
  const [ver, setVer] = useState<number | null>(null);
  const text = useAsync(
    () => api.get<any>(`/knowledge/documents/${id}/text`, { version: ver ?? undefined }),
    [id, ver],
  );
  const [a, setA] = useState(1);
  const [b, setB] = useState(2);
  const diff = useAsync(
    () => api.get<any>(`/knowledge/documents/${id}/diff`, { from: a, to: b }),
    [id, a, b],
    tab === "diff" && (versions.data?.length || 0) > 1,
  );
  const [up, setUp] = useState(false);
  const [exp, setExp] = useState("");
  const d = doc.data;
  useTitle(d?.title || "Document");
  const reqApproval = useAction(
    async () => {
      await api.post(`/knowledge/documents/${id}/approval`);
      toast.ok("Sent for approval");
      doc.reload();
    },
    { onError: toast.fail },
  );
  const rollback = useAction(
    async (v: number) => {
      if (
        !(await confirm({
          title: `Go back to version ${v}?`,
          body: "This adds a new version with the older content. Nothing is lost.",
          confirm: "Go back",
        }))
      )
        return;
      await api.post(`/knowledge/documents/${id}/rollback`, { version: v });
      toast.ok("Rolled back");
      doc.reload();
      versions.reload();
      text.reload();
    },
    { onError: toast.fail },
  );
  const setExpiry = useAction(
    async (clear?: boolean) => {
      await api.put(`/knowledge/documents/${id}/expiry`, { expires_at: clear ? null : toUnix(exp) });
      toast.ok(clear ? "Review date removed" : "Review date set");
      setExp("");
      doc.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async () => {
      if (
        !(await confirm({
          title: "Delete this document?",
          body: "It is removed from the knowledge base along with all its versions. The assistant will no longer be able to cite it.",
          confirm: "Delete",
          danger: true,
        }))
      )
        return;
      await api.del(`/knowledge/documents/${id}`);
      toast.ok("Deleted");
      nav("/knowledge");
    },
    { onError: toast.fail },
  );
  const vs = versions.data || [];
  return (
    <div className="page">
      <AsyncView state={doc}>
        {(x) => (
          <>
            <PageHead
              eyebrow={(<Link to="/knowledge">← Knowledge</Link>) as any}
              title={x.title}
              lead={[titleCase(x.doc_type), titleCase(x.category?.replace(/_/g, " ")), x.metadata?.filename]
                .filter(Boolean)
                .join(" · ")}
              actions={
                <div className="row gap-sm">
                  {can("knowledge.write") && <Button onClick={() => setUp(true)}>Upload a new version</Button>}
                  {can("knowledge.write") && x.approval_state !== "approved" && x.approval_state !== "pending" && (
                    <Button variant="primary" loading={reqApproval.busy} onClick={() => reqApproval.run()}>
                      Request approval
                    </Button>
                  )}
                  {can("knowledge.admin") && (
                    <Button variant="danger" onClick={() => del.run()}>
                      Delete
                    </Button>
                  )}
                </div>
              }
            />
            {x.expires_at && x.expires_at * 1000 < Date.now() && (
              <Alert kind="warn" title="This document is past its review date">
                Check that it is still correct, then upload a new version or extend the date.
              </Alert>
            )}
            <div className="doc-layout mt">
              <div className="col gap">
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { id: "text", label: "Content" },
                    { id: "versions", label: "Versions", count: vs.length },
                    { id: "diff", label: "Compare versions", hidden: vs.length < 2 },
                  ].filter((t) => !t.hidden)}
                />
                {tab === "text" && (
                  <Card
                    title={ver ? `Version ${ver}` : "Current version"}
                    actions={
                      vs.length > 1 && (
                        <select
                          className="select sm"
                          value={ver ?? ""}
                          onChange={(e) => setVer(e.target.value ? Number(e.target.value) : null)}
                        >
                          <option value="">Latest</option>
                          {vs.map((v) => (
                            <option key={v.version} value={v.version}>
                              Version {v.version}
                            </option>
                          ))}
                        </select>
                      )
                    }
                  >
                    <AsyncView state={text}>{(t) => <div className="reader">{t.text}</div>}</AsyncView>
                  </Card>
                )}
                {tab === "versions" && (
                  <Card>
                    <Table
                      rows={vs}
                      rowKey={(r) => String(r.version)}
                      cols={[
                        { key: "v", head: "Version", render: (r) => <b>v{r.version}</b> },
                        { key: "w", head: "Added", render: (r) => fmtDateTime(r.created_at) },
                        {
                          key: "n",
                          head: "What changed",
                          render: (r) => r.change_note || <span className="muted">—</span>,
                        },
                        { key: "c", head: "Length", num: true, render: (r) => `${fmtNum(r.chars, 0)} characters` },
                        {
                          key: "a",
                          head: "",
                          render: (r) => (
                            <div className="row gap-sm">
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => {
                                  setVer(r.version);
                                  setTab("text");
                                }}
                              >
                                Read
                              </Button>
                              {can("knowledge.write") && r.version !== x.current_version && (
                                <Button size="xs" onClick={() => rollback.run(r.version)}>
                                  Go back to this
                                </Button>
                              )}
                              {r.version === x.current_version && <Badge kind="ok">Current</Badge>}
                            </div>
                          ),
                        },
                      ]}
                    />
                  </Card>
                )}
                {tab === "diff" && (
                  <Card title="What changed between versions">
                    <div className="row mb">
                      <span>From</span>
                      <select className="select sm" value={a} onChange={(e) => setA(Number(e.target.value))}>
                        {vs.map((v) => (
                          <option key={v.version} value={v.version}>
                            v{v.version}
                          </option>
                        ))}
                      </select>
                      <span>to</span>
                      <select className="select sm" value={b} onChange={(e) => setB(Number(e.target.value))}>
                        {vs.map((v) => (
                          <option key={v.version} value={v.version}>
                            v{v.version}
                          </option>
                        ))}
                      </select>
                    </div>
                    <AsyncView state={diff}>{(dd) => <DiffView d={dd} />}</AsyncView>
                  </Card>
                )}
              </div>
              <div className="col gap">
                <Card title="Details">
                  <KV
                    items={[
                      ["Status", <StatusBadge status={x.approval_state} label={APPROVAL[x.approval_state]} />],
                      ["Access", <Badge kind={CLASS_TONE[x.classification]}>{titleCase(x.classification)}</Badge>],
                      ["Version", `v${x.current_version}`],
                      ["Size", fmtBytes(x.size_bytes)],
                      ["Words", x.metadata?.word_count != null ? fmtNum(x.metadata.word_count, 0) : undefined],
                      ["Pages", x.metadata?.pages],
                      ["Language", x.language && titleCase(x.language)],
                      ["Quality", x.quality_score != null ? fmtPct(x.quality_score, 0, true) : undefined],
                      ["Effective from", x.effective_from ? fmtDate(x.effective_from) : undefined],
                      ["Review by", x.expires_at ? fmtDate(x.expires_at) : "No date set"],
                      ["Added", fmtDateTime(x.created_at)],
                      ["Last changed", fmtDateTime(x.updated_at)],
                    ]}
                  />
                  {!!x.metadata?.warnings?.length && (
                    <Alert kind="warn" title="Notes from reading the file">
                      {x.metadata.warnings.join(" ")}
                    </Alert>
                  )}
                </Card>
                {can("knowledge.write") && (
                  <Card title="Review date" sub="Flag this document for review on a set date">
                    <div className="row" style={{ alignItems: "flex-end" }}>
                      <TextInput type="date" value={exp} onChange={(e) => setExp(e.target.value)} />
                      <Button disabled={!exp} loading={setExpiry.busy} onClick={() => setExpiry.run()}>
                        Set
                      </Button>
                      {x.expires_at && (
                        <Button variant="ghost" onClick={() => setExpiry.run(true)}>
                          Remove
                        </Button>
                      )}
                    </div>
                  </Card>
                )}
              </div>
            </div>
            {up && versions.data && (
              <UploadDialog
                sources={[{ id: x.source_id, name: "This document's source", status: "active" }]}
                replace={x}
                onClose={() => setUp(false)}
                onDone={() => {
                  setUp(false);
                  doc.reload();
                  versions.reload();
                  text.reload();
                }}
              />
            )}
          </>
        )}
      </AsyncView>
    </div>
  );
}
