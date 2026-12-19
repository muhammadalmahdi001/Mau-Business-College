// Runs a non-interactive command inside the same sandbox as a learner's shell (package installs, venv creation, listings).
// Output is streamed to a callback and the last part is returned; a wall-clock timeout kills the whole process group.
import { spawn } from "node:child_process";
import { buildLaunch } from "./sandbox.mjs";

export function runSandboxed(
  manager,
  ctx,
  argv,
  { timeoutMs = 120000, onData, extraEnv = {}, cpuSeconds, cwd, maxCapture = 256 * 1024 } = {},
) {
  const cfg = manager.cfg;
  const env = { ...ctx.env, ...extraEnv };
  const launch = buildLaunch(cfg, {
    wsDir: ctx.wsDir,
    command: cwd
      ? ["/bin/sh", "-c", `cd "$1" && shift && exec "$@"`, "vtl-job", cwd, ...argv]
      : argv,
    env,
    uid: ctx.uid,
    gid: ctx.gid,
    profile: manager.profile,
    cpuSeconds,
  });
  const child = spawn(launch.file, launch.args, {
    env: launch.env,
    cwd: launch.cwd,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let captured = "";
  let timedOut = false;
  const take = (d) => {
    const s = d.toString("utf8");
    captured += s;
    if (captured.length > maxCapture) captured = captured.slice(-maxCapture);
    try {
      onData?.(s);
    } catch {
      /* listener errors never stop a job */
    }
  };
  child.stdout.on("data", take);
  child.stderr.on("data", take);
  const killGroup = (sig = "SIGKILL") => {
    try {
      process.kill(-child.pid, sig);
    } catch {
      /* gone */
    }
    try {
      child.kill(sig);
    } catch {
      /* gone */
    }
  };
  const timer = setTimeout(() => {
    timedOut = true;
    killGroup();
  }, timeoutMs);
  timer.unref();
  const done = new Promise((resolve) => {
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: 127, signal: null, timedOut, output: `${captured}\n${e.message}` });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, timedOut, output: captured });
    });
  });
  return { child, done, kill: killGroup };
}
