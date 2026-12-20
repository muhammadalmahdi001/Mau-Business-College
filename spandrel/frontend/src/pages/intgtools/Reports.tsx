import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { useSession } from "../../state/session";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

export default function Reports() {
  const { can } = useSession();
  const confirm = useConfirm();
  const list = useAsync<any>(() => api.get("/intg/reports"), []);
  const [kind, setKind] = useState("activity"), [period, setPeriod] = useState("week"), [conn, setConn] = useState("");
  const [shown, setShown] = useState<any>(null), [note, setNote] = useState("");
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  return (
    <Card title="Reports" sub="Summaries of activity and use, kept so you can look back.">
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <label>Kind<select className="input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="activity">Activity</option><option value="usage">Usage</option></select></label>
      <label>Period<select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></label>
      <Button onClick={() => act.run(async () => { const r: any = await api.post("/intg/reports/build", { kind, period }); setShown(r); list.reload(); })}>Make report</Button>
      <AsyncView state={list}>{(d: any) => d.reports.length === 0 ? <p>No reports yet.</p> : d.reports.map((r: any) => (
        <p key={r.id}><b>{r.kind}</b> from {new Date(r.period_start * 1000).toLocaleDateString()} to {new Date(r.period_end * 1000).toLocaleDateString()} ({r.status}){r.pushed_at ? " sent to portal" : ""}{" "}
          <Button onClick={() => act.run(async () => setShown(await api.get(`/intg/reports/${r.id}`)))}>View</Button></p>
      ))}</AsyncView>
      {shown && (
        <Alert title="Report details">
          <pre style={{ overflowX: "auto", whiteSpace: "pre-wrap" }}>{JSON.stringify(shown, null, 2)}</pre>
          {shown.id && (can("intg.sync")
            ? <>
              <label>Portal connection to send to (leave empty for the default)<input className="input" value={conn} onChange={(e) => setConn(e.target.value)} /></label>
              <Button onClick={async () => { if (await confirm({ title: "Send this report to the portal?", confirm: "Yes, send" })) act.run(async () => { const r: any = await api.post(`/intg/reports/${shown.id}/push`, conn ? { connector: conn } : {}); setNote(`Queued to send (${r.status}).`); list.reload(); }); }}>Send to portal</Button>
              {note}
            </>
            : <p>You can read reports but not send them.</p>)}
        </Alert>
      )}
    </Card>
  );
}
