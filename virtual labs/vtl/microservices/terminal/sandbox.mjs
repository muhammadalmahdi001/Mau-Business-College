// Isolation for learner shells and package installs.
//
// Profiles
//   userns  New user, mount, pid, ipc and uts namespaces (util-linux `unshare`, no root needed). Inside: the learner is "root" of a
//           private world that has a private /tmp, a private /proc (no other processes visible), the learner's workspace mounted as
//           the home directory, and every other workspace plus the service data directory hidden behind an empty tmpfs.
//           The real root file system is read-only for them (files owned by host root are not writable from an unprivileged mapping).
//   none    No namespaces. Only environment scrubbing, resource limits and the working directory. Development only.
//
// Neither profile restricts the network by itself: egress policy is enforced by the proxy (egress.mjs) for well-behaved tools and by
// the container/network policy in production (see docs/TERMINAL.md). That limit is stated, not hidden.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const INIT_SCRIPT = `
set -e
mount --make-rprivate / 2>/dev/null || true
if [ -d "$VTL_HOME_MOUNT" ]; then mount --rbind "$VTL_WS" "$VTL_HOME_MOUNT"; fi
mount -t tmpfs -o "size=\${VTL_TMP_MB}m,mode=1777,nosuid,nodev" tmpfs /tmp 2>/dev/null || true
mount -t tmpfs -o "size=64m,mode=1777,nosuid,nodev" tmpfs /dev/shm 2>/dev/null || true
if [ -n "$VTL_HIDE" ] && [ -d "$VTL_HIDE" ]; then mount -t tmpfs -o "size=1m,mode=555" tmpfs "$VTL_HIDE" 2>/dev/null || true; fi
cd "$VTL_HOME_MOUNT" 2>/dev/null || cd "$VTL_WS"
unset VTL_WS VTL_HIDE VTL_HOME_MOUNT VTL_TMP_MB
exec "$@"
`;

let detected = null;

export function resetDetection() {
  detected = null;
}

export function detectProfile(cfg, { force } = {}) {
  if (detected && !force) return detected;
  const want = cfg.sandbox;
  const result = { profile: "none", reason: "", setuid: false };
  const unshare = spawnSync("unshare", ["-Urmpf", "--kill-child", "--mount-proc", "true"], {
    encoding: "utf8",
    timeout: 5000,
  });
  const usernsOk = unshare.status === 0;
  const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
  if (want === "none") {
    result.reason = "forced by TERM_SANDBOX=none";
  } else if (usernsOk) {
    result.profile = "userns";
    result.reason = "user namespaces available";
    if (isRoot) {
      const sp = spawnSync("setpriv", ["--version"], { encoding: "utf8" });
      result.setuid = sp.status === 0;
      if (!result.setuid) {
        // Running as root without setpriv would make the "root" inside the sandbox the real root: refuse rather than pretend.
        result.profile = "none";
        result.reason =
          "service runs as root but setpriv is missing, so privileges cannot be dropped";
      }
    }
  } else {
    result.reason = `user namespaces unavailable (${(unshare.stderr || unshare.error?.message || "unshare failed").trim().split("\n")[0]})`;
    if (want === "userns") result.profile = "unavailable";
  }
  result.isRoot = isRoot;
  result.homeMount = cfg.homeMount || (fs.existsSync("/home/learner") ? "/home/learner" : "/mnt");
  detected = result;
  return result;
}

// Deterministic per-user uid when the service is root (so file permissions add a second wall between learners).
export function uidFor(cfg, userId, alloc) {
  const base = cfg.sandboxUid;
  return base + alloc(userId);
}

export function makeUidAllocator(file) {
  let map = {};
  try {
    map = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    map = {};
  }
  return (userId) => {
    if (map[userId] === undefined) {
      const next = Object.values(map).reduce((a, b) => Math.max(a, b), -1) + 1;
      map[userId] = next;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(map));
    }
    return map[userId];
  };
}

const MIB = 1024 * 1024;

export function limitArgs(
  cfg,
  { cpuSeconds = cfg.cpuSecondsLimit, procs = cfg.maxProcesses } = {},
) {
  return [
    `--cpu=${Math.max(1, Math.floor(cpuSeconds))}`,
    `--fsize=${Math.floor(cfg.maxFileSizeMb * MIB)}`,
    `--nofile=${cfg.maxOpenFiles}`,
    `--nproc=${procs}`,
    "--core=0",
  ];
}

// Build the argv that starts `command` (array) for `user` with workspace `wsDir`.
export function buildLaunch(
  cfg,
  { wsDir, command, env, uid, gid, profile = detectProfile(cfg), cpuSeconds, tmpMb = 256 },
) {
  const lim = limitArgs(cfg, { cpuSeconds });
  if (profile.profile === "userns") {
    const inner = [
      "unshare",
      "--user",
      "--map-root-user",
      "--mount",
      "--pid",
      "--ipc",
      "--uts",
      "--fork",
      "--kill-child",
      "--mount-proc",
      "/bin/sh",
      "-c",
      INIT_SCRIPT,
      "vtl-init",
      ...command,
    ];
    const chain = [...inner];
    if (profile.isRoot && profile.setuid) {
      chain.unshift(
        "setpriv",
        `--reuid=${uid}`,
        `--regid=${gid}`,
        "--clear-groups",
        "--bounding-set=-all",
        "--no-new-privs",
      );
    }
    const argv = ["prlimit", ...lim, "--", ...chain];
    return {
      file: argv[0],
      args: argv.slice(1),
      env: {
        ...env,
        VTL_WS: wsDir,
        VTL_HIDE: cfg.dataDir,
        VTL_HOME_MOUNT: profile.homeMount,
        VTL_TMP_MB: String(tmpMb),
      },
      cwd: "/",
      home: profile.homeMount,
      profile: "userns",
    };
  }
  const argv = ["prlimit", ...lim, "--", ...command];
  return { file: argv[0], args: argv.slice(1), env, cwd: wsDir, home: wsDir, profile: "none" };
}

export function describeProfile(cfg) {
  const p = detectProfile(cfg);
  return {
    profile: p.profile,
    reason: p.reason,
    runsAsRoot: p.isRoot,
    dropsPrivileges: p.profile === "userns" && (!p.isRoot || p.setuid),
    homeMount: p.homeMount,
  };
}

export { INIT_SCRIPT };
