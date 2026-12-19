import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-002",
  lab: "SDLAB",
  title: "Isolated code execution environment",
  summary:
    "Runs student JavaScript in a separate permission-restricted process with CPU-time, heap, wall-clock and output limits; reports stdout, runtime, and the exact limit hit.",
  fields: [
    f(
      "code",
      "area",
      'const squares = [];\nfor (let i = 1; i <= 5; i++) squares.push(i * i);\nconsole.log("squares:", squares);\nfunction add(a, b) { return a + b; }',
    ),
    f("timeoutMs", "number", 1500),
    f("memoryMb", "number", 64),
  ],
  async run(i) {
    need(i.timeoutMs >= 100 && i.timeoutMs <= 5000, "timeoutMs 100-5000");
    need(i.memoryMb >= 16 && i.memoryMb <= 256, "memoryMb 16-256");
    need(String(i.code).length <= 50000, "code too large (50 KB max)");
    const r = await runJs({ code: i.code, timeoutMs: i.timeoutMs, memMb: i.memoryMb });
    return {
      status: r.status,
      stdout: r.stdout,
      error: r.error || null,
      cpuMs: r.ms ?? null,
      wallMs: r.wallMs,
      limits: {
        timeoutMs: i.timeoutMs,
        memoryMb: i.memoryMb,
        filesystem: "denied",
        network: "denied",
        childProcess: "denied",
        env: "empty",
      },
      feedback: {
        ok: "Program finished within limits.",
        timeout: "Time limit exceeded - look for an infinite loop or inefficient algorithm.",
        error: "Runtime error - read the message and fix the line.",
        "out-of-memory": "Memory limit exceeded.",
        crashed: "Process crashed.",
      }[r.status],
    };
  },
});
