import { defineService } from "../../core/service";
export default defineService<
  { errors: Array<{ message: string; stack?: string; context?: Record<string, unknown> }> },
  Array<{ message: string; context: Record<string, unknown> }>
>(
  {
    code: "POE-OPS-007",
    name: "Record application errors without leaking sensitive data",
    roles: "any",
    covers: ["POE-OPS-008", "POE-SEC-030"],
  },
  ({ errors }) => {
    const SENS =
      /(password|secret|token|authorization|cookie|national.?id|phone|email|candidate.?no)/i;
    const scrub = (s: string) =>
      s
        .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
        .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, "$1 [redacted]")
        .replace(/\b\d{8,}\b/g, "[number]");
    return errors.map((e) => ({
      message: scrub(e.message),
      context: Object.fromEntries(
        Object.entries(e.context ?? {}).map(([k, v]) => [
          k,
          SENS.test(k) ? "[redacted]" : typeof v === "string" ? scrub(v) : v,
        ]),
      ),
    }));
  },
);
