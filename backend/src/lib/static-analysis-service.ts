// A36 SEC032 — static application security testing. Import a SARIF report (CodeQL, Semgrep and most SAST tools write it); each result becomes a tracked vulnerability with its file and line. The scanner runs in CI, not in the app.
import { ingest, history } from "./scan-ingest-core.js";
import { parseSarif } from "./a36-sec-rules.js";
export const importSarif = (actor: { id: string; role: string }, tool: string, text: string) =>
  ingest(actor, "sast", tool || "SARIF", text, parseSarif);
export const sastHistory = (actor: { role: string }) => history(actor, "sast");
