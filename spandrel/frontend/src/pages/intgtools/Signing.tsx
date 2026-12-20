import { useState } from "react";
import { api } from "../../api/client";
import { useAction } from "../../lib/hooks";
import { Alert, Button, Card } from "../../ui/kit";

export default function Signing() {
  const [connector, setConnector] = useState(""), [method, setMethod] = useState("POST"), [path, setPath] = useState("/"), [body, setBody] = useState("");
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  return (
    <Card title="Signing check" sub="See the signature this system would add to a message for a portal connection. Use it to check the portal accepts our signature.">
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <label>Connection name<input className="input" value={connector} onChange={(e) => { setConnector(e.target.value); setHeaders(null); }} /></label>
      <label>Method<select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{["POST", "PUT", "PATCH", "GET", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select></label>
      <label>Path<input className="input" value={path} onChange={(e) => setPath(e.target.value)} /></label>
      <label>Message body<textarea className="input" rows={4} value={body} onChange={(e) => { setBody(e.target.value); setHeaders(null); }} /></label>
      <Button disabled={!connector.trim() || !path.startsWith("/")} onClick={() => act.run(async () => setHeaders((await api.post<any>("/intg/signing/sign", { connector: connector.trim(), method, path, body })).headers))}>Make signature</Button>
      {!path.startsWith("/") && <p>The path must start with /.</p>}
      {headers && <Alert title="Headers to send"><ul>{Object.entries(headers).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul><p>These show only the signature, never the secret.</p></Alert>}
    </Card>
  );
}
