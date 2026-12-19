// A36 SEC033 — dynamic application security testing. Import an OWASP ZAP JSON report from a scan of the running site; informational alerts are skipped, the rest become tracked vulnerabilities pointing at the affected URL. Running the scan needs a deployed target and is outside the app.
import { ingest, history } from "./scan-ingest-core.js";
import { parseZap } from "./a36-sec-rules.js";
export const importZap = (actor: { id: string; role: string }, text: string) =>
  ingest(actor, "dast", "OWASP ZAP", text, parseZap);
export const dastHistory = (actor: { role: string }) => history(actor, "dast");
