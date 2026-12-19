// Which TCP ports are a learner's own programs listening on?
// Learners share the host's network (no per-learner network namespace), so a port number alone proves nothing about who owns it.
// To be sure a preview only ever reaches the learner's OWN server, we read /proc: take every process in the learner's terminal
// trees, collect the socket inodes they hold open, and keep only the listening TCP sockets that match. Linux only.
import fs from "node:fs";
import { snapshot, treeOf } from "./proctree.mjs";

const LOOPBACKISH = new Set([
  "00000000",
  "0100007F",
  "00000000000000000000000000000000",
  "00000000000000000000000001000000",
]);

function parseTable(file, v6) {
  const out = new Map(); // inode -> { port, addr }
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return out;
  }
  for (const line of text.split("\n").slice(1)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10 || f[3] !== "0A") continue; // 0A = LISTEN
    const [addr, port] = f[1].split(":");
    if (!LOOPBACKISH.has(addr)) continue; // only sockets reachable from this machine's loopback
    const inode = f[9];
    if (inode && inode !== "0")
      out.set(inode, {
        port: parseInt(port, 16),
        addr: v6
          ? addr === "00000000000000000000000001000000"
            ? "::1"
            : "::"
          : addr === "0100007F"
            ? "127.0.0.1"
            : "0.0.0.0",
        v6,
      });
  }
  return out;
}

export function listeningSockets(procRoot = "/proc") {
  const all = parseTable(`${procRoot}/net/tcp`, false);
  for (const [k, v] of parseTable(`${procRoot}/net/tcp6`, true)) if (!all.has(k)) all.set(k, v);
  return all;
}

// pids: array of root pids (one per live session). Returns [{ port, addr, pid, comm }] sorted by port.
export function listeningFor(rootPids, { procRoot = "/proc", procs } = {}) {
  const table = listeningSockets(procRoot);
  if (!table.size || !rootPids.length) return [];
  const snap = procs || snapshot(procRoot);
  const found = new Map();
  for (const root of rootPids) {
    for (const p of treeOf(root, snap)) {
      let fds;
      try {
        fds = fs.readdirSync(`${procRoot}/${p.pid}/fd`);
      } catch {
        continue;
      }
      for (const fd of fds) {
        let target;
        try {
          target = fs.readlinkSync(`${procRoot}/${p.pid}/fd/${fd}`);
        } catch {
          continue;
        }
        const m = /^socket:\[(\d+)\]$/.exec(target);
        if (!m) continue;
        const s = table.get(m[1]);
        if (s && !found.has(s.port))
          found.set(s.port, { port: s.port, addr: s.addr, pid: p.pid, comm: p.comm });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.port - b.port);
}

// Address to connect to for a listening entry: loopback for wildcard and IPv4 loopback binds, ::1 for IPv6-only loopback binds.
export const connectHost = (entry) => (entry.addr === "::1" ? "::1" : "127.0.0.1");
