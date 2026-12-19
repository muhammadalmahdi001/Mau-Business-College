// Reads /proc once and answers "which processes belong to session X, how much memory/CPU do they use".
// Used by the watchdog (memory limit, process-count limit) and by the resource panel. Linux only; elsewhere it returns empty results.
import fs from "node:fs";

const PAGE = 4096;
const HZ = 100; // clock ticks per second on Linux

export function snapshot(procRoot = "/proc") {
  const procs = new Map();
  let names;
  try {
    names = fs.readdirSync(procRoot);
  } catch {
    return procs;
  }
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    let stat;
    try {
      stat = fs.readFileSync(`${procRoot}/${n}/stat`, "utf8");
    } catch {
      continue;
    }
    // comm may contain spaces/parens: split on the last ')'
    const close = stat.lastIndexOf(")");
    if (close < 0) continue;
    const comm = stat.slice(stat.indexOf("(") + 1, close);
    const rest = stat.slice(close + 2).split(" ");
    const ppid = Number(rest[1]);
    const utime = Number(rest[11]);
    const stime = Number(rest[12]);
    let rss = 0;
    try {
      rss = Number(fs.readFileSync(`${procRoot}/${n}/statm`, "utf8").split(" ")[1]) * PAGE;
    } catch {
      /* exited */
    }
    procs.set(Number(n), {
      pid: Number(n),
      ppid,
      comm,
      state: rest[0],
      cpuSec: (utime + stime) / HZ,
      rss,
    });
  }
  return procs;
}

export function treeOf(rootPid, procs) {
  const kids = new Map();
  for (const p of procs.values()) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p.pid);
  }
  const out = [];
  const stack = [rootPid];
  while (stack.length) {
    const pid = stack.pop();
    const p = procs.get(pid);
    if (p) out.push(p);
    for (const k of kids.get(pid) || []) stack.push(k);
  }
  return out;
}

export function summarize(rootPid, procs) {
  const tree = treeOf(rootPid, procs);
  return {
    count: tree.length,
    rssBytes: tree.reduce((a, p) => a + p.rss, 0),
    cpuSec: tree.reduce((a, p) => a + p.cpuSec, 0),
    top: tree
      .sort((a, b) => b.rss - a.rss)
      .slice(0, 5)
      .map((p) => ({ pid: p.pid, comm: p.comm, rssMb: Math.round(p.rss / 1048576) })),
  };
}

export function killTree(rootPid, procs, signal = "SIGKILL") {
  const tree = treeOf(rootPid, procs);
  let killed = 0;
  for (const p of tree.reverse()) {
    try {
      process.kill(p.pid, signal);
      killed++;
    } catch {
      /* already gone or not ours */
    }
  }
  return killed;
}
