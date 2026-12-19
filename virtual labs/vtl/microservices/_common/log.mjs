// Structured JSON-lines logger. Level via VTL_LOG_LEVEL (debug|info|warn|error|silent). Secret-looking keys are masked.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const SECRET_KEY = /(token|secret|password|authorization|key|cookie)/i;

export function scrub(v, depth = 0) {
  if (depth > 4 || v == null) return v;
  if (typeof v === "string") return v.length > 500 ? `${v.slice(0, 500)}…(${v.length})` : v;
  if (Array.isArray(v)) return v.slice(0, 30).map((x) => scrub(x, depth + 1));
  if (typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = SECRET_KEY.test(k) ? "***" : scrub(x, depth + 1);
    return o;
  }
  return v;
}

export function createLogger(
  service,
  {
    level = process.env.VTL_LOG_LEVEL || "info",
    sink = (line) => process.stdout.write(`${line}\n`),
  } = {},
) {
  const min = LEVELS[level] ?? 20;
  const emit = (lvl, msg, fields) => {
    if (LEVELS[lvl] < min) return;
    sink(
      JSON.stringify({
        ts: new Date().toISOString(),
        lvl,
        svc: service,
        msg,
        ...scrub(fields || {}),
      }),
    );
  };
  return {
    debug: (m, f) => emit("debug", m, f),
    info: (m, f) => emit("info", m, f),
    warn: (m, f) => emit("warn", m, f),
    error: (m, f) => emit("error", m, f),
  };
}
