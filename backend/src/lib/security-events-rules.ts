// A31 IAM024/025/038 — device + sign-in history and suspicious-login detection. Pure rules.
import { createHash } from "node:crypto";

export type EventKind =
  | "login_success"
  | "login_failed"
  | "password_changed"
  | "password_reset"
  | "sessions_revoked";
export type SecEvent = {
  kind: EventKind | string;
  at: Date;
  ip: string | null;
  deviceId: string | null;
  deviceLabel: string | null;
};

/** Short, human-readable device label from a user-agent. Never stores the raw string. */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\//.test(s)
      ? "Opera"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Chrome\//.test(s)
          ? "Chrome"
          : /Safari\//.test(s)
            ? "Safari"
            : "Unknown browser";
  const os = /Windows/.test(s)
    ? "Windows"
    : /Android/.test(s)
      ? "Android"
      : /iPhone|iPad|iOS/.test(s)
        ? "iOS"
        : /Mac OS X|Macintosh/.test(s)
          ? "macOS"
          : /Linux/.test(s)
            ? "Linux"
            : "Unknown OS";
  return `${browser} on ${os}`;
}
/** Stable, non-reversible device id: browser + OS family only, so a browser update does not look like a new device. */
export function deviceId(ua: string | null | undefined, userId: string): string {
  return createHash("sha256")
    .update(`${userId}|${deviceLabel(ua)}`)
    .digest("hex")
    .slice(0, 16);
}
/** First two IPv4 octets (or first four IPv6 groups) — enough to tell "same network" from "different network". */
export function networkOf(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, "").match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}`;
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : null;
}

export type Flag = {
  code: "new_device" | "new_network" | "after_failures" | "rapid_network_change";
  message: string;
};
const MIN = 60_000;
/**
 * Flags a successful sign-in against what we already know. The very first sign-in is never "new"
 * (there is nothing to compare with), so a brand-new account does not alarm anyone.
 */
export function assessLogin(
  history: SecEvent[],
  current: { at: Date; ip: string | null; deviceId: string | null },
): Flag[] {
  const ok = history.filter((e) => e.kind === "login_success");
  const flags: Flag[] = [];
  if (ok.length > 0) {
    if (current.deviceId && !ok.some((e) => e.deviceId === current.deviceId))
      flags.push({
        code: "new_device",
        message: "Signed in from a device we have not seen before.",
      });
    const net = networkOf(current.ip);
    if (net && !ok.some((e) => networkOf(e.ip) === net))
      flags.push({ code: "new_network", message: "Signed in from a new network." });
    const last = [...ok].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    const lastNet = networkOf(last.ip);
    if (net && lastNet && net !== lastNet && current.at.getTime() - last.at.getTime() < 10 * MIN)
      flags.push({ code: "rapid_network_change", message: "Two networks within 10 minutes." });
  }
  const recentFails = history.filter(
    (e) => e.kind === "login_failed" && current.at.getTime() - e.at.getTime() <= 30 * MIN,
  ).length;
  if (recentFails >= 5)
    flags.push({
      code: "after_failures",
      message: `${recentFails} failed attempts in the last 30 minutes before this sign-in.`,
    });
  return flags;
}

export function deviceList(history: SecEvent[]) {
  const m = new Map<
    string,
    { deviceId: string; label: string; lastSeen: Date; signIns: number; lastIp: string | null }
  >();
  for (const e of history) {
    if (e.kind !== "login_success" || !e.deviceId) continue;
    const d = m.get(e.deviceId) ?? {
      deviceId: e.deviceId,
      label: e.deviceLabel ?? "Unknown device",
      lastSeen: e.at,
      signIns: 0,
      lastIp: e.ip,
    };
    d.signIns++;
    if (e.at >= d.lastSeen) {
      d.lastSeen = e.at;
      d.lastIp = e.ip;
    }
    m.set(e.deviceId, d);
  }
  return [...m.values()].sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime());
}

/** Only the last four octets-worth of an address is hidden from the owner's own view of other people's networks — here we mask the last IPv4 octet for display. */
export function maskIp(ip: string | null): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, "").match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/);
  return v4 ? `${v4[1]}.x` : ip.split(":").slice(0, 3).join(":") + ":…";
}

const PASSWORD_KINDS = new Set(["password_changed", "password_reset"]);
export function passwordHistory(history: SecEvent[]) {
  const rows = history
    .filter((e) => PASSWORD_KINDS.has(e.kind))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  return {
    changes: rows.map((r) => ({ kind: r.kind, at: r.at })),
    lastChangedAt: rows[0]?.at ?? null,
  };
}
export function passwordAgeDays(lastChangedAt: Date | null, now: Date): number | null {
  return lastChangedAt ? Math.floor((now.getTime() - lastChangedAt.getTime()) / 86_400_000) : null;
}

export function canRevoke(
  actorRole: string,
  actorId: string,
  targetId: string,
  targetRole: string,
): string | null {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actorRole))
    return "Only an administrator can sign a user out everywhere.";
  if (actorId === targetId) return "Use “Sign out everywhere” on your own account page instead.";
  if (targetRole === "SUPER_ADMIN" && actorRole !== "SUPER_ADMIN")
    return "Only a super administrator can sign out a super administrator.";
  return null;
}
