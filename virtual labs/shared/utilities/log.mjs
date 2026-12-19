// Structured JSON logger: one line per record. Secrets must never be passed in, and anything that slips through is scrubbed (INT-168).
import { scrub, scrubString } from "./scrub.mjs";
import { RotatingFile } from "./logsink.mjs";
let fileSink = null,
  fileKey = "";
function file(env) {
  const f = env.MAU_LOG_FILE;
  if (!f) return null;
  const key = `${f}|${env.MAU_LOG_MAX_BYTES}|${env.MAU_LOG_KEEP}`;
  if (!fileSink || fileKey !== key) {
    fileSink = new RotatingFile(f, {
      maxBytes: +env.MAU_LOG_MAX_BYTES || 10485760,
      keep: +env.MAU_LOG_KEEP || 5,
    });
    fileKey = key;
  }
  return fileSink;
}
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
export function logger(
  component,
  { level = process.env.MAU_LOG_LEVEL || "info", sink = null } = {},
) {
  const min = LEVELS[level] ?? 20;
  const emit = (lvl, msg, extra) => {
    if ((LEVELS[lvl] ?? 20) < min) return;
    const clean = process.env.MAU_LOG_SCRUB === "0" ? extra : scrub(extra),
      rec = {
        ts: new Date().toISOString(),
        level: lvl,
        component,
        msg: process.env.MAU_LOG_SCRUB === "0" ? msg : scrubString(msg),
        ...clean,
      };
    if (sink) sink(rec);
    const f = file(process.env);
    if (f) f.write(JSON.stringify(rec));
    if (process.env.MAU_LOG_QUIET === "1") return;
    (lvl === "error" || lvl === "warn" ? process.stderr : process.stdout).write(
      JSON.stringify(rec) + "\n",
    );
  };
  return {
    debug: (m, x) => emit("debug", m, x),
    info: (m, x) => emit("info", m, x),
    warn: (m, x) => emit("warn", m, x),
    error: (m, x) => emit("error", m, x),
  };
}
