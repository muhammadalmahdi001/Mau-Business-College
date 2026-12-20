// Formatting helpers shared by every screen. Server timestamps are Unix seconds (floats).

export function fmtDate(ts?: number | string | null): string {
  if (ts === undefined || ts === null || ts === "") return "—";
  const d = typeof ts === "number" ? new Date(ts * 1000) : new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(ts?: number | string | null): string {
  if (ts === undefined || ts === null || ts === "") return "—";
  const d = typeof ts === "number" ? new Date(ts * 1000) : new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtTime(ts?: number | null): string {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" });
}

export function fmtRel(ts?: number | null): string {
  if (!ts) return "never";
  const diff = Date.now() / 1000 - ts;
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [60, "s"],
    [3600, "m"],
    [86400, "h"],
    [86400 * 30, "d"],
  ];
  let out: string;
  if (abs < 45) out = "just now";
  else if (abs < 3600) out = `${Math.round(abs / 60)} min`;
  else if (abs < 86400) out = `${Math.round(abs / 3600)} h`;
  else if (abs < 86400 * 45) out = `${Math.round(abs / 86400)} d`;
  else return fmtDate(ts);
  void units;
  if (out === "just now") return out;
  return diff >= 0 ? `${out} ago` : `in ${out}`;
}

export function fmtBytes(n?: number | null): string {
  if (n === undefined || n === null) return "—";
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024,
    i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${u[i]}`;
}

export function fmtNum(n?: number | null, digits = 2): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "—";
  if (Number.isInteger(n)) return n.toLocaleString("en-KE");
  const abs = Math.abs(n);
  const d = abs >= 1000 ? 0 : abs >= 100 ? 1 : digits;
  return n.toLocaleString("en-KE", { maximumFractionDigits: d });
}

export function fmtPct(n?: number | null, digits = 0, isFraction = false): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "—";
  const v = isFraction ? n * 100 : n;
  return `${v.toFixed(digits)}%`;
}

export function fmtMoney(n?: number | null, cur = "KES"): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "—";
  return `${cur} ${n.toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
}

export function fmtMs(n?: number | null): string {
  if (n === undefined || n === null) return "—";
  return n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${n.toFixed(n < 10 ? 1 : 0)} ms`;
}

export function fmtDuration(s?: number | null): string {
  if (s === undefined || s === null) return "—";
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  const h = Math.floor(s / 3600);
  if (h < 48) return `${h} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export function initials(name?: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function titleCase(s?: string | null): string {
  if (!s) return "";
  return String(s)
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function clip(s: string | undefined | null, n = 120): string {
  if (!s) return "";
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function toUnix(dateStr: string): number | undefined {
  if (!dateStr) return undefined;
  const t = new Date(dateStr).getTime();
  return isNaN(t) ? undefined : t / 1000;
}

export function csvList(s: string): string[] {
  return s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function pluralise(n: number, one: string, many?: string): string {
  return `${n} ${n === 1 ? one : many || one + "s"}`;
}

export function safeJson(text: string): { ok: true; value: any } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Invalid JSON" };
  }
}

export function pretty(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function saveText(text: string, filename: string, mime = "text/plain") {
  saveBlob(new Blob([text], { type: mime + ";charset=utf-8" }), filename);
}
