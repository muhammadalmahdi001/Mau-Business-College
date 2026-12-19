// B12 — pure rules (no database), unit-tested in tests/b12-rules.test.ts.
export const SMALL = 5;
/** TKT-015: hide groups under `min`; if only one group is hidden, hide the next smallest too so it cannot be worked out from the total. */
export function suppress(counts: Record<string, number>, min = SMALL) {
  const sorted = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => a[1] - b[1]);
  let hide = sorted.filter(([, n]) => n < min).length;
  if (hide === 1 && sorted.length > 1) hide = 2;
  return { shown: Object.fromEntries(sorted.slice(hide).reverse()), hiddenGroups: hide };
}
const SECRET_KEYS =
  /^(password|passwordHash|tokenHash|secretHash|keyHash|codeHash|recoveryHashes|secret|secretEnc|mfaSecret|clientSecret|privateKey|apiSecret)$/i;
const HASH_VALUE = /^(\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}|\$argon2[a-z]*\$.+|\$scrypt\$.+)$/;
export const REDACTED = "[redacted]";
/** ICT-032: one rule for every read response. Booleans, numbers and empty values pass (e.g. `secret: false`). */
export function redact(v: unknown, key = ""): unknown {
  if (typeof v === "string")
    return (SECRET_KEYS.test(key) && v) || HASH_VALUE.test(v) ? REDACTED : v;
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === "object") {
    const j =
      typeof (v as { toJSON?: unknown }).toJSON === "function"
        ? (v as { toJSON(): unknown }).toJSON()
        : v;
    if (j !== v) return redact(j, key);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, k)]));
  }
  return v;
}
/** RPT-012: columns that never leave in an export. */
export const NEVER_EXPORT = [
  "passwordhash",
  "tokenhash",
  "password",
  "mfasecret",
  "secret",
  "recoveryhashes",
];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export function boundCsv(csv: string, maxRows: number, extraDrop: string[] = []) {
  const bom = csv.startsWith("\ufeff") ? "\ufeff" : "";
  const rows = parseCsv(csv.slice(bom.length));
  if (!rows.length) return { csv, truncated: false, total: 0, dropped: [] as string[] };
  const drop = new Set([...NEVER_EXPORT, ...extraDrop.map(norm)]);
  const keep = rows[0].map((h) => !drop.has(norm(h)));
  const total = rows.length - 1,
    truncated = total > maxRows,
    dropped = rows[0].filter((_, i) => !keep[i]);
  if (!truncated && !dropped.length) return { csv, truncated, total, dropped };
  const out = rows
    .slice(0, maxRows + 1)
    .map((r) =>
      r
        .filter((_, i) => keep[i] !== false)
        .map(esc)
        .join(","),
    )
    .join("\n");
  return {
    csv:
      bom +
      out +
      "\n" +
      (truncated
        ? `"Only the first ${maxRows} of ${total} rows are included. Narrow the filters for the rest."\n`
        : ""),
    truncated,
    total,
    dropped,
  };
}
const ip4 = (s: string) => {
  const p = s.replace(/^::ffff:/, "").split(".");
  return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x < 256)
    ? p.reduce((a, x) => a * 256 + +x, 0)
    : null;
};
export function inCidr(ip: string, cidr: string) {
  const [base, bitsText = "32"] = cidr.split("/");
  const a = ip4(ip === "::1" ? "127.0.0.1" : ip),
    b = ip4(base),
    bits = Number(bitsText);
  if (a === null || b === null || !(bits >= 0 && bits <= 32)) return false;
  const size = 2 ** (32 - bits);
  return Math.floor(a / size) === Math.floor(b / size);
}
export const validCidr = (c: string) =>
  /^(\d{1,3}\.){3}\d{1,3}(\/([0-9]|[12]\d|3[0-2]))?$/.test(c) && inCidr(c.split("/")[0], c);
export type ContextRule = {
  name: string;
  pathPrefix: string;
  roles: string[];
  allowCidr: string;
  fromHour: number;
  toHour: number;
  active: boolean;
};
/** IAM-007: the first active rule covering this request that the context fails, or null. */
export function contextViolation(
  rules: ContextRule[],
  x: { path: string; role: string; ip: string; hour: number },
) {
  for (const r of rules) {
    if (
      !r.active ||
      !x.path.startsWith(r.pathPrefix) ||
      (r.roles.length && !r.roles.includes(x.role))
    )
      continue;
    if (r.allowCidr && !r.allowCidr.split(",").some((c) => inCidr(x.ip, c.trim())))
      return { rule: r.name, why: "from this network" };
    const inHours =
      r.fromHour <= r.toHour
        ? x.hour >= r.fromHour && x.hour < r.toHour
        : x.hour >= r.fromHour || x.hour < r.toHour;
    if (!inHours) return { rule: r.name, why: "at this time of day" };
  }
  return null;
}
/** IAM-016: every API request names a RESOURCE.ACTION permission. */
export function permissionFor(method: string, path: string) {
  const seg = path.split("/").filter(Boolean)[0] ?? "";
  const resource = seg
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .slice(0, 41);
  const action =
    method === "GET" || method === "HEAD"
      ? "READ"
      : method === "POST"
        ? "CREATE"
        : method === "DELETE"
          ? "DELETE"
          : "UPDATE";
  return { resource, action, name: `${resource}.${action}` };
}
/** IAM-022: operations that need a fresh proof of identity. */
export function needsStepUp(method: string, path: string) {
  if (method === "GET") return /^\/data-export\/.+/.test(path);
  if (method === "OPTIONS" || method === "HEAD") return false;
  return [
    /^\/registry-b12\/(context-rules|permissions|policy)/,
    /^\/role-permissions/,
    /^\/users\/[^/]+(\/(role|active|status|deactivate))?$/,
    /\/destroy$/,
    /\/revoke$/,
  ].some((re) => re.test(path));
}
export const expiryStage = (daysLeft: number) => [0, 7, 30, 60].find((s) => daysLeft <= s) ?? null;
/** RPT-012 for spreadsheets and PDFs: same row cap and same removed columns as CSV. */
export function boundTable<T>(
  columns: string[],
  rows: T[][],
  maxRows: number,
  extraDrop: string[] = [],
) {
  const drop = new Set([...NEVER_EXPORT, ...extraDrop.map(norm)]);
  const keep = columns.map((c) => !drop.has(norm(c)));
  return {
    columns: columns.filter((_, i) => keep[i]),
    rows: rows.slice(0, maxRows).map((r) => r.filter((_, i) => keep[i])),
    truncated: rows.length > maxRows,
  };
}
