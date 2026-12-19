// A36 SEC031 — dependency vulnerability scanning. Import the JSON from `npm audit --json` (run in CI or on a workstation); each vulnerable package becomes a tracked vulnerability with a deadline by severity. Running the scanner itself needs the package registry and is not done inside the app.
import { ingest, history } from "./scan-ingest-core.js";
import { parseNpmAudit } from "./a36-sec-rules.js";
export const importNpmAudit = (actor: { id: string; role: string }, text: string) =>
  ingest(actor, "dependency", "npm audit", text, parseNpmAudit);
export const dependencyHistory = (actor: { role: string }) => history(actor, "dependency");
