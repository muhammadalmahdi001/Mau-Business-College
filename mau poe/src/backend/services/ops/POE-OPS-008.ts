import { defineService, needRt } from "../../core/service";
/** Error recording that cannot leak: strips emails, phone numbers, bearer tokens, JWTs, long hex/base64 secrets, national-ID-like numbers and URL query strings from messages and stack frames, keeps only the error class, a stable fingerprint, and the first project stack frames; counts repeats instead of storing duplicates. */
import { createHash } from "node:crypto";
export function scrub(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[jwt]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [token]")
    .replace(
      /(password|secret|token|api[_-]?key|authorization)(["'\s:=]+)[^\s"',;}]+/gi,
      "$1$2[redacted]",
    )
    .replace(/\b[a-f0-9]{32,}\b/gi, "[hex]")
    .replace(/\b[A-Za-z0-9+/]{40,}={0,2}\b/g, "[blob]")
    .replace(/(\+?254|0)[17]\d{8}\b/g, "[phone]")
    .replace(/\b\d{7,8}\b/g, "[number]")
    .replace(/\?[^\s)"']+/g, "?[query]");
}
export default defineService<
  { error: { name?: string; message?: string; stack?: string }; where: string; actorId?: string },
  { fingerprint: string; occurrences: number; message: string }
>(
  {
    code: "POE-OPS-008",
    name: "Record application errors without leaking sensitive data",
    roles: "any",
  },
  ({ error, where, actorId }, ctx) => {
    const rt = needRt(ctx);
    const name = (error.name ?? "Error").replace(/[^\w.]/g, "").slice(0, 60);
    const message = scrub(String(error.message ?? "")).slice(0, 300);
    const frames = String(error.stack ?? "")
      .split("\n")
      .slice(1)
      .filter((l) => !l.includes("node_modules") && !l.includes("node:internal"))
      .slice(0, 5)
      .map((l) =>
        scrub(
          l
            .trim()
            .replace(/\(?\/[^\s:]*\/(src|dist)\//, "(")
            .replace(/^at\s+/, ""),
        ).slice(0, 160),
      );
    const fp = createHash("sha256")
      .update([name, where, message.replace(/\d+/g, "N"), frames[0] ?? ""].join("|"))
      .digest("hex")
      .slice(0, 16);
    const prev = rt.store.get<{ count: number; firstSeen: string }>("ops.errors", fp);
    const now = ctx.now().toISOString();
    const n = (prev?.count ?? 0) + 1;
    rt.store.put("ops.errors", fp, {
      fingerprint: fp,
      name,
      where,
      message,
      frames,
      count: n,
      firstSeen: prev?.firstSeen ?? now,
      lastSeen: now,
      lastActorHash: actorId
        ? createHash("sha256").update(actorId).digest("hex").slice(0, 8)
        : undefined,
    });
    if (!prev)
      rt.audit({
        actor: "system:errors",
        action: "error.first_seen",
        entity: "error",
        entityId: fp,
        data: { name, where },
      });
    return { fingerprint: fp, occurrences: n, message };
  },
);
