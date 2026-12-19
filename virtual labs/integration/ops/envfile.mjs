// @ts-check
// INT-167: a tiny .env reader (no dependency). Used by the live reload (SIGHUP / admin endpoint) so a rotated secret written to the
// env file reaches a running gateway without a restart. KEY=VALUE, optional "export ", single or double quotes, # comments.
import { readFileSync, existsSync } from "node:fs";
export function parseEnvFile(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
      (v.startsWith("'") && v.endsWith("'") && v.length >= 2)
    ) {
      const q = v[0];
      v = v.slice(1, -1);
      if (q === '"') v = v.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}
export const readEnvFile = (path) =>
  path && existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
