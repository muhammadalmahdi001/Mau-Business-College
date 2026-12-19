// Turning the lab's technical names into words a learner reads. Codes and camelCase never reach the screen.
const ACRONYMS = new Set([
  "id",
  "ip",
  "ipv4",
  "ipv6",
  "dns",
  "csv",
  "sd",
  "api",
  "url",
  "cpu",
  "ram",
  "kpi",
  "roi",
  "npv",
  "irr",
  "apr",
  "aml",
  "kyc",
  "pii",
  "dpi",
  "rgb",
  "hsl",
  "cmyk",
  "wcag",
  "sql",
  "html",
  "http",
  "https",
  "tls",
  "ssh",
  "jwt",
  "vlan",
  "nat",
  "mac",
  "ttl",
  "wpm",
  "ocr",
  "pdf",
  "xml",
  "json",
  "iqr",
  "mad",
  "vpn",
  "acl",
  "lan",
  "wan",
  "dhcp",
  "utc",
  "gpa",
  "sla",
  "ocr",
  "pin",
  "atm",
  "sms",
  "smtp",
  "snmp",
  "raid",
  "ups",
  "os",
  "ai",
  "ml",
  "knn",
  "ols",
  "roc",
  "auc",
  "psi",
  "ks",
  "cv",
  "mse",
  "rmse",
  "mae",
  "ssh",
  "ftp",
  "sha",
  "hmac",
  "crc",
  "bom",
  "mfa",
  "ssl",
  "hsts",
  "cors",
  "ocr",
  "tcp",
  "udp",
  "icmp",
  "bgp",
  "ospf",
  "rip",
  "qos",
  "mtu",
  "rtt",
  "wifi",
  "ssid",
  "gps",
  "vat",
  "paye",
  "nhif",
  "nssf",
  "kes",
  "usd",
  "ict",
  "hr",
  "it",
  "faq",
  "uuid",
  "cidr",
]);
const SUFFIX = {
  pct: "(%)",
  ms: "(ms)",
  kb: "(KB)",
  mb: "(MB)",
  sec: "(sec)",
  secs: "(sec)",
  mins: "(min)",
  hrs: "(hrs)",
  hz: "(Hz)",
};
/** appetiteScore -> "Appetite score";  coefficientOfVariationPct -> "Coefficient of variation (%)" */
export function humanize(name) {
  const words = String(name ?? "")
    .replace(/[_\-.]+/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  const out = words.map((w, i) => {
    const l = w.toLowerCase();
    if (SUFFIX[l] && i === words.length - 1 && words.length > 1) return SUFFIX[l];
    if (ACRONYMS.has(l)) return l.toUpperCase();
    return i === 0 ? l[0].toUpperCase() + l.slice(1) : l;
  });
  return out.join(" ").replace(/\s+\(/, " (");
}
export const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "") || "item";
export const plural = (n, one, many = one + "s") =>
  `${Number(n).toLocaleString()} ${n === 1 ? one : many}`;
export function fmtNumber(n) {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return n.toLocaleString();
  const a = Math.abs(n);
  return n.toLocaleString(undefined, { maximumFractionDigits: a >= 1000 ? 2 : a >= 1 ? 4 : 6 });
}
const MIN = 60e3,
  HOUR = 36e5,
  DAY = 864e5;
export function when(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = Date.now() - t;
  if (d < MIN) return "just now";
  if (d < HOUR) return plural(Math.floor(d / MIN), "minute") + " ago";
  if (d < DAY) return plural(Math.floor(d / HOUR), "hour") + " ago";
  if (d < 14 * DAY) return plural(Math.floor(d / DAY), "day") + " ago";
  return new Date(t).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
export const dateTime = (iso) => {
  const t = new Date(iso);
  return Number.isNaN(+t)
    ? ""
    : t.toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};
export const ROLE_LABEL = { student: "Student", trainer: "Trainer", admin: "Administrator" };
