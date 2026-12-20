import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtRel, saveBlob, titleCase } from "../../lib/format";
import { CLASSIFICATIONS, CLASS_TONE, ROLE_LABEL } from "../../lib/labels";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Modal,
  Card,
  Check,
  Details,
  Empty,
  KV,
  Select,
  Stat,
  StatusBadge,
  Table,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";

/* ───── Structure ───── */
function OutlineNode({ n }: { n: any }) {
  return (
    <li style={{ listStyle: "none" }}>
      <div style={{ padding: "3px 0", fontWeight: n.level <= 1 ? 600 : 400 }}>
        {n.number && <span className="muted">{n.number} </span>}
        {n.title}
      </div>
      {!!n.children?.length && (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {n.children.map((c: any, i: number) => (
            <OutlineNode key={i} n={c} />
          ))}
        </ul>
      )}
    </li>
  );
}
export function StructureTab({ id }: { id: string }) {
  const [clauses, setClauses] = useState(false);
  const s = useAsync(() => api.get<any>(`/doc/documents/${id}/structure`, { clauses: clauses ? 1 : 0 }), [id, clauses]);
  return (
    <AsyncView state={s}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Headings" value={d.headings?.length ?? 0} />
            <Stat label="Lists" value={d.lists?.length ?? 0} />
            <Stat label="Tables" value={d.stats?.tables ?? 0} />
            <Stat label="Deepest level" value={d.stats?.max_depth ?? 0} />
          </div>
          {!!d.numbering_problems?.length && (
            <Alert kind="warn" title="Numbering problems">
              {d.numbering_problems.map((p: any) => (typeof p === "string" ? p : p.message)).join(" · ")}
            </Alert>
          )}
          <div className="grid g2">
            <Card title="Outline">
              {d.outline?.length ? (
                <ul style={{ margin: 0, padding: 0 }}>
                  {d.outline.map((n: any, i: number) => (
                    <OutlineNode key={i} n={n} />
                  ))}
                </ul>
              ) : (
                <Empty title="No headings found" />
              )}
            </Card>
            <Card title="Contents list">
              {d.toc?.length ? (
                <div className="list">
                  {d.toc.map((t: any, i: number) => (
                    <div key={i} className="list-item" style={{ paddingLeft: 10 + (t.level - 1) * 14 }}>
                      <span>
                        {t.number && `${t.number} `}
                        {t.title}
                      </span>
                      {t.page != null && <span className="muted small">p. {t.page}</span>}
                    </div>
                  ))}
                </div>
              ) : (
                <Empty title="No contents list" />
              )}
            </Card>
          </div>
          <Check checked={clauses} onChange={setClauses}>
            Also find numbered clauses (useful for policies and contracts)
          </Check>
          {d.clauses && (
            <Card title="Clauses">
              <ResultView data={d.clauses} />
            </Card>
          )}
        </div>
      )}
    </AsyncView>
  );
}

/* ───── Tables and conversion ───── */
export function TablesTab({ id, doc }: { id: string; doc: any }) {
  const t = useAsync(() => api.get<any>(`/doc/documents/${id}/tables`), [id]);
  const eng = useAsync(() => api.get<any>("/doc/convert/engines"), []);
  const [engine, setEngine] = useState("internal");
  const [target, setTarget] = useState("");
  const toast = useToast();
  const exp = useAction(
    async (index: number | undefined, format: string) => {
      const r = await api.blob("GET", `/doc/documents/${id}/tables/export`, undefined, { index, format });
      saveBlob(r.blob, r.filename);
    },
    { onError: toast.fail },
  );
  const conv = useAction(
    async () => {
      const r = await api.blob("GET", `/doc/documents/${id}/convert`, undefined, { target, engine });
      saveBlob(r.blob, r.filename);
      toast.ok("Converted");
    },
    { onError: toast.fail },
  );
  const targets: string[] = eng.data?.[engine]?.targets || [];
  return (
    <div className="col gap-lg">
      <AsyncView state={t}>
        {(d) =>
          d.count ? (
            <>
              {!!d.total_mismatches && (
                <Alert kind="warn" title={`${d.total_mismatches} totals do not add up`}>
                  The totals row in at least one table differs from the sum of its rows.
                </Alert>
              )}
              {d.tables.map((tb: any) => (
                <Card
                  key={tb.index}
                  title={tb.caption || `Table ${tb.index + 1}`}
                  sub={`${tb.row_count} rows × ${tb.columns} columns${tb.page != null ? ` · page ${tb.page}` : ""}`}
                  actions={
                    <div className="row gap-sm">
                      <Button size="xs" onClick={() => exp.run(tb.index, "csv")}>
                        CSV
                      </Button>
                      <Button size="xs" onClick={() => exp.run(tb.index, "xlsx")}>
                        Excel
                      </Button>
                      <Button size="xs" onClick={() => exp.run(tb.index, "json")}>
                        JSON
                      </Button>
                    </div>
                  }
                >
                  <div className="table-wrap">
                    <table className="table compact">
                      <thead>
                        <tr>
                          {(tb.header || []).map((h: string, i: number) => (
                            <th key={i}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(tb.rows || []).slice(0, 50).map((r: string[], i: number) => (
                          <tr key={i}>
                            {r.map((c, j) => (
                              <td key={j} className={tb.column_types?.[j]?.type === "number" ? "num" : ""}>
                                {c}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!!tb.total_checks?.length && (
                    <div className="mt">
                      {tb.total_checks.map((c: any, i: number) => (
                        <Badge key={i} kind={c.ok === false ? "bad" : "ok"}>
                          {c.ok === false ? "Total mismatch" : "Total checks out"}
                        </Badge>
                      ))}
                    </div>
                  )}
                </Card>
              ))}
            </>
          ) : (
            <Empty title="No tables in this document" />
          )
        }
      </AsyncView>
      <Card title="Convert this document" sub="Save it in another format.">
        <AsyncView state={eng}>
          {(e) => (
            <div className="row wrap" style={{ alignItems: "flex-end" }}>
              <Select
                label="Using"
                value={engine}
                onChange={(v) => {
                  setEngine(v);
                  setTarget("");
                }}
                options={Object.entries<any>(e)
                  .filter(([, v]) => v.available)
                  .map(([k]) => ({ value: k, label: k === "internal" ? "Built-in converter" : titleCase(k) }))}
              />
              <Select
                label="Convert to"
                placeholder="Choose a format"
                value={target}
                onChange={setTarget}
                options={targets.map((x) => ({ value: x, label: x.toUpperCase() }))}
              />
              <Button variant="primary" loading={conv.busy} disabled={!target} onClick={() => conv.run()}>
                Convert and download
              </Button>
            </div>
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───── Connections ───── */
export function Links({ id }: { id: string }) {
  const links = useAsync(() => api.get<any>(`/doc/documents/${id}/links`), [id]);
  const related = useAsync(() => api.get<any>(`/doc/documents/${id}/related`), [id]);
  const matches = useAsync(() => api.get<any>(`/doc/documents/${id}/knowledge-matches`), [id]);
  const graph = useAsync(() => api.get<any>(`/doc/documents/${id}/graph`), [id]);
  const sim = useAsync(() => api.get<any>(`/doc/documents/${id}/similar`), [id]);
  const all = useAsync(() => api.get<any>("/doc/documents", { limit: 200 }), []);
  const toast = useToast();
  const [dst, setDst] = useState("");
  const [rel, setRel] = useState("related");
  const [note, setNote] = useState("");
  const add = useAction(
    async () => {
      await api.post(`/doc/documents/${id}/links`, {
        dst_kind: "doc",
        dst_id: dst,
        relation: rel,
        note: note || undefined,
      });
      setDst("");
      setNote("");
      links.reload();
      graph.reload();
      toast.ok("Linked");
    },
    { onError: toast.fail },
  );
  const rm = useAction(
    async (lid: string) => {
      await api.del(`/doc/links/${lid}`);
      links.reload();
      graph.reload();
    },
    { onError: toast.fail },
  );
  const auto = useAction(
    async () => {
      const r: any = await api.post(`/doc/documents/${id}/links/auto`);
      toast.ok(`${r?.created ?? r?.count ?? 0} links found`);
      links.reload();
      graph.reload();
    },
    { onError: toast.fail },
  );
  const [pubOpen, setPubOpen] = useState(false);
  const [pubSrc, setPubSrc] = useState("");
  const pubSources = useAsync(() => api.get<any[]>("/knowledge/sources"), [], pubOpen);
  const publish = useAction(
    async () => {
      await api.post(`/doc/documents/${id}/publish-knowledge`, { source_id: pubSrc });
      toast.ok("Sent to the knowledge base for approval");
      setPubOpen(false);
    },
    { onError: toast.fail },
  );
  const nodeTitle = (n: any) => n.title || n.id;
  return (
    <div className="col gap-lg">
      {pubOpen && (
        <Modal
          title="Publish to the knowledge base"
          sub="A copy goes to the approvers of the source you choose. It is not visible to others until approved."
          onClose={() => setPubOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPubOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={publish.busy} disabled={!pubSrc} onClick={() => publish.run()}>
                Send for approval
              </Button>
            </>
          }
        >
          <AsyncView state={pubSources}>
            {(rows) => (
              <Select
                label="Knowledge source"
                placeholder="Choose where it belongs"
                value={pubSrc}
                onChange={setPubSrc}
                options={rows.map((r: any) => ({ value: r.id, label: r.name || r.title }))}
              />
            )}
          </AsyncView>
        </Modal>
      )}
      <div className="grid g2">
        <Card
          title="Links from this document"
          actions={
            <Button size="xs" loading={auto.busy} onClick={() => auto.run()}>
              Find links automatically
            </Button>
          }
        >
          <AsyncView state={links}>
            {(d) => (
              <>
                {(d.links || []).length ? (
                  <div className="list">
                    {d.links.map((l: any) => (
                      <div key={l.id} className="list-item">
                        <div>
                          {l.dst_kind === "doc" ? (
                            <Link to={`/documents/${l.dst_id}`}>
                              <b>{l.title || l.dst_id}</b>
                            </Link>
                          ) : (
                            <Link to={`/knowledge/documents/${l.dst_id}`}>
                              <b>{l.title || l.dst_id}</b>
                            </Link>
                          )}
                          <div className="muted small">
                            {titleCase(l.relation)}
                            {l.note ? ` · ${l.note}` : ""}
                          </div>
                        </div>
                        <Button size="xs" variant="ghost" onClick={() => rm.run(l.id)}>
                          Remove
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">No links yet.</div>
                )}
                {!!d.backlinks?.length && (
                  <>
                    <div className="divider-label">Linked from</div>
                    <div className="list">
                      {d.backlinks.map((l: any) => (
                        <div key={l.id} className="list-item">
                          <Link to={`/documents/${l.src_id || l.file_id}`}>{l.title || l.src_id}</Link>
                          <span className="muted small">{titleCase(l.relation)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </AsyncView>
          <div className="divider-label">Add a link</div>
          <div className="col gap-sm">
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Select
                label="Document"
                placeholder="Choose"
                value={dst}
                onChange={setDst}
                options={(all.data?.items || [])
                  .filter((d: any) => d.id !== id)
                  .map((d: any) => ({ value: d.id, label: d.title }))}
              />
              <Select
                label="Relation"
                value={rel}
                onChange={setRel}
                options={["related", "supersedes", "cites", "supports", "contradicts", "attachment"].map((x) => ({
                  value: x,
                  label: titleCase(x),
                }))}
              />
            </div>
            <TextInput placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div>
              <Button disabled={!dst} loading={add.busy} onClick={() => add.run()}>
                Add link
              </Button>
            </div>
          </div>
        </Card>
        <div className="col gap">
          <Card title="Related documents" sub="By shared content">
            <AsyncView state={related}>
              {(d) =>
                (d.related || []).length ? (
                  <div className="list">
                    {d.related.map((r: any, i: number) => (
                      <div key={i} className="list-item">
                        <Link to={`/documents/${r.file_id || r.id}`}>{r.title}</Link>
                        <span className="muted small">{Math.round((r.score ?? r.similarity ?? 0) * 100)}%</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">Nothing related found.</div>
                )
              }
            </AsyncView>
          </Card>
          <Card title="Similar documents" sub="Near-duplicates and variants">
            <AsyncView state={sim}>
              {(d) => {
                const rows = d.similar || d.results || (Array.isArray(d) ? d : []);
                return rows.length ? (
                  <div className="list">
                    {rows.map((r: any, i: number) => (
                      <div key={i} className="list-item">
                        <Link to={`/documents/${r.file_id || r.id}`}>{r.title}</Link>
                        <span className="muted small">{Math.round((r.score ?? r.similarity ?? 0) * 100)}%</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">No similar documents.</div>
                );
              }}
            </AsyncView>
          </Card>
          <Card
            title="In the college knowledge base"
            sub="Approved documents that cover the same ground"
            actions={
              <Button size="xs" onClick={() => setPubOpen(true)}>
                Publish this to knowledge
              </Button>
            }
          >
            <AsyncView state={matches}>
              {(d) => {
                const rows = d.matches || d.documents || (Array.isArray(d) ? d : []);
                return rows.length ? (
                  <div className="list">
                    {rows.map((r: any, i: number) => (
                      <div key={i} className="list-item">
                        <Link to={`/knowledge/documents/${r.document_id || r.id}`}>{r.title}</Link>
                        <span className="muted small">{Math.round((r.score ?? 0) * 100)}%</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">No close matches.</div>
                );
              }}
            </AsyncView>
          </Card>
        </div>
      </div>
      <Card title="Connection map" sub="This document and everything it is linked to">
        <AsyncView state={graph}>
          {(g) =>
            (g.edges || []).length ? (
              <div className="col gap-sm">
                {g.edges.map((e: any, i: number) => {
                  const a = g.nodes.find((n: any) => n.id === e.src || n.id === e.from);
                  const b = g.nodes.find((n: any) => n.id === e.dst || n.id === e.to);
                  return (
                    <div key={i} className="row gap-sm wrap">
                      <span className="node-pill">{a ? nodeTitle(a) : e.src}</span>
                      <span className="muted">— {titleCase(e.relation)} →</span>
                      <span className="node-pill">{b ? nodeTitle(b) : e.dst}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty title="Not connected to anything yet" />
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───── Access ───── */
export function Access({ id, doc, onChanged }: { id: string; doc: any; onChanged: () => void }) {
  const a = useAsync(() => api.get<any>(`/doc/documents/${id}/access`), [id]);
  const eff = useAsync(() => api.get<any>(`/doc/documents/${id}/access/effective`), [id]);
  const users = useAsync(() => api.get<any[]>("/admin/users"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const [type, setType] = useState("user");
  const [pid, setPid] = useState("");
  const [perm, setPerm] = useState("view");
  const share = useAction(
    async () => {
      await api.post(`/doc/documents/${id}/share`, {
        principal_type: type,
        principal_id: type === "tenant" ? "*" : pid,
        permission: perm,
      });
      toast.ok("Access granted");
      a.reload();
      eff.reload();
    },
    { onError: toast.fail },
  );
  const revoke = useAction(
    async (g: any) => {
      if (!(await confirm({ title: "Remove this access?", confirm: "Remove", danger: true }))) return;
      await api.del(`/doc/documents/${id}/share`, { principal_type: g.principal_type, principal_id: g.principal_id });
      a.reload();
      eff.reload();
    },
    { onError: toast.fail },
  );
  const setCls = useAction(
    async (c: string) => {
      await api.put(`/doc/documents/${id}/classification`, { classification: c });
      toast.ok("Access level changed");
      a.reload();
      onChanged();
    },
    { onError: toast.fail },
  );
  const nameOf = (g: any) =>
    g.principal_type === "user"
      ? users.data?.find((u) => u.id === g.principal_id)?.display_name || g.principal_id
      : g.principal_type === "role"
        ? `Everyone who is ${ROLE_LABEL[g.principal_id] || g.principal_id}`
        : "Everyone in the college";
  return (
    <div className="grid g2">
      <div className="col gap">
        <AsyncView state={a}>
          {(d) => (
            <Card title="Who has access">
              <KV
                items={[
                  ["Owner", d.owner?.name],
                  [
                    "Access level",
                    <Select
                      size="sm"
                      value={d.classification}
                      onChange={(v) => setCls.run(v)}
                      options={CLASSIFICATIONS.map((c) => ({ value: c, label: titleCase(c) }))}
                    />,
                  ],
                ]}
              />
              <div className="divider-label">Shared with</div>
              {d.grants?.length ? (
                <div className="list">
                  {d.grants.map((g: any, i: number) => (
                    <div key={i} className="list-item">
                      <div>
                        <b>{nameOf(g)}</b>
                        <div className="muted small">
                          {titleCase(g.permission)}
                          {g.expires_at ? ` · until ${fmtDateTime(g.expires_at)}` : ""}
                        </div>
                      </div>
                      <Button size="xs" variant="ghost" onClick={() => revoke.run(g)}>
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted">Not shared with anyone.</div>
              )}
              {!!d.via_collections?.length && (
                <>
                  <div className="divider-label">Through collections</div>
                  {d.via_collections.map((c: any, i: number) => (
                    <div key={i} className="small">
                      {c.name || c.collection_id}
                    </div>
                  ))}
                </>
              )}
            </Card>
          )}
        </AsyncView>
        <Card title="Share">
          <div className="col gap">
            <Select
              label="With"
              value={type}
              onChange={(v) => {
                setType(v);
                setPid("");
              }}
              options={[
                { value: "user", label: "A person" },
                { value: "role", label: "Everyone with a role" },
                { value: "tenant", label: "Everyone in the college" },
              ]}
            />
            {type === "user" && (
              <Select
                label="Person"
                placeholder="Choose"
                value={pid}
                onChange={setPid}
                options={(users.data || []).map((u) => ({ value: u.id, label: u.display_name }))}
              />
            )}
            {type === "role" && (
              <Select
                label="Role"
                placeholder="Choose"
                value={pid}
                onChange={setPid}
                options={Object.entries(ROLE_LABEL).map(([v, l]) => ({ value: v, label: l }))}
              />
            )}
            <Select
              label="They may"
              value={perm}
              onChange={setPerm}
              options={[
                { value: "view", label: "View" },
                { value: "comment", label: "View and comment" },
                { value: "edit", label: "Edit" },
                { value: "admin", label: "Manage access" },
              ]}
            />
            <div>
              <Button
                variant="primary"
                disabled={type !== "tenant" && !pid}
                loading={share.busy}
                onClick={() => share.run()}
              >
                Share
              </Button>
            </div>
          </div>
        </Card>
      </div>
      <Card title="Everyone who can open this" sub="The result of ownership, sharing, roles and collections combined">
        <AsyncView state={eff}>
          {(d) => (
            <Table
              compact
              rows={d.users as any[]}
              rowKey={(r: any) => r.user_id}
              cols={[
                { key: "n", head: "Person", render: (r: any) => <b>{r.name}</b> },
                { key: "r", head: "Role", render: (r: any) => ROLE_LABEL[r.role] || r.role },
                { key: "p", head: "May", render: (r: any) => <Badge>{titleCase(r.permission)}</Badge> },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───── History ───── */
export function History({ id }: { id: string }) {
  const h = useAsync(() => api.get<any[]>(`/doc/documents/${id}/history`, { limit: 200 }), [id]);
  const sum = useAsync(() => api.get<any>(`/doc/documents/${id}/history/summary`), [id]);
  const ver = useAsync(() => api.get<any[]>(`/doc/documents/${id}/versions`), [id]);
  const [v, setV] = useState<any>(null);
  const toast = useToast();
  const verify = useAction(async () => setV(await api.get(`/doc/documents/${id}/history/verify`)), {
    onError: toast.fail,
  });
  return (
    <div className="col gap-lg">
      <AsyncView state={sum}>{(s) => <ResultView data={s} title="Summary of activity" />}</AsyncView>
      <Card title="Versions">
        <AsyncView state={ver}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r) => String(r.version)}
              cols={[
                { key: "v", head: "Version", render: (r) => <b>v{r.version}</b> },
                { key: "t", head: "Title", render: (r) => r.title },
                { key: "c", head: "Characters", num: true, render: (r) => fmtNum(r.chars, 0) },
                {
                  key: "s",
                  head: "",
                  render: (r) =>
                    r.current ? (
                      <Badge kind="ok">Current</Badge>
                    ) : (
                      <span className="muted small">Archived {r.archived_at ? fmtRel(r.archived_at) : ""}</span>
                    ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card
        title="Everything done to this document"
        sub="A tamper-evident log of reading, AI use and changes"
        actions={
          <Button size="sm" loading={verify.busy} onClick={() => verify.run()}>
            Verify the log
          </Button>
        }
      >
        {v &&
          (v.ok ? (
            <Alert kind="ok" title="The log is intact">
              {v.entries} entries checked.
            </Alert>
          ) : (
            <Alert kind="bad" title="The log has been altered">
              {(v.problems || []).join(" · ")}
            </Alert>
          ))}
        <AsyncView state={h}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r) => String(r.seq)}
              cols={[
                { key: "w", head: "When", render: (r) => fmtDateTime(r.created_at) },
                { key: "a", head: "Action", render: (r) => titleCase(String(r.action).replace(/_/g, " ")) },
                { key: "m", head: "Model", render: (r) => r.model || <span className="muted">None used</span> },
                {
                  key: "t",
                  head: "Tokens",
                  num: true,
                  render: (r) => (r.tokens_in || r.tokens_out ? `${r.tokens_in} / ${r.tokens_out}` : "—"),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}
