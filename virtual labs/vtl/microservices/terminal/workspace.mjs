// Per-learner workspaces: one directory per user holding their projects, venv, node_modules and caches.
// Responsibilities: safe path resolution (no escaping the workspace, no following links out), usage measurement,
// ownership for the sandbox uid, starter templates, and reset.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bad, forbidden, notFound } from "../_common/http.mjs";
import { safeId } from "../_common/auth.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES_DIR = path.join(HERE, "templates");

export const HIDDEN_ROOT_DIRS = new Set([
  ".cache",
  ".npm",
  ".local",
  ".vtl",
  ".config",
  ".ipython",
  ".jupyter",
  ".npm-global",
]);
export const PROTECTED_NAMES = new Set([".vtl"]); // directories the file API will not write into

export function wsPath(cfg, userId) {
  if (!safeId(userId)) throw bad("Invalid user id for workspace");
  return path.join(cfg.workspacesDir, userId);
}

// Create (or repair) a learner's workspace. Safe to call on every request: if the folder was deleted and recreated while the
// service was running (admin cleanup, restore from backup, reset), the fixed sub-folders are created again and ownership and
// permissions are put right, instead of leaving the learner with a home they cannot write to.
export async function ensureWorkspace(cfg, userId, { uid, gid } = {}) {
  const dir = wsPath(cfg, userId);
  const asRoot = uid !== undefined && process.getuid?.() === 0;
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const fixed = ["projects", ".vtl", ".cache", ".local", ".local/bin"];
  let wrong = false;
  const check = async (p) => {
    let st;
    try {
      st = await fsp.lstat(p);
    } catch {
      return;
    }
    if (asRoot && (st.uid !== uid || st.gid !== (gid ?? uid))) wrong = true;
    if (!asRoot && process.getuid && st.uid !== process.getuid()) wrong = true;
    if ((st.mode & 0o700) !== 0o700 && !st.isSymbolicLink()) {
      try {
        await fsp.chmod(p, (st.mode & 0o7777) | 0o700);
      } catch {
        /* not ours */
      }
    }
  };
  await check(dir);
  for (const sub of fixed) {
    const p = path.join(dir, sub);
    let st = null;
    try {
      st = await fsp.lstat(p);
    } catch {
      /* missing */
    }
    if (st && !st.isDirectory()) {
      await fsp.rm(p, { force: true });
      st = null;
    } // a stray file where a folder belongs
    if (!st) {
      await fsp.mkdir(p, { recursive: true, mode: 0o700 });
      wrong = true;
    } else await check(p);
  }
  const metaFile = path.join(dir, ".vtl", "workspace.json");
  let meta;
  try {
    meta = JSON.parse(await fsp.readFile(metaFile, "utf8"));
  } catch {
    meta = null;
  }
  if (!meta) {
    meta = {
      user: userId,
      createdAt: new Date().toISOString(),
      profile: null,
      venv: null,
      welcome: true,
    };
    await fsp.writeFile(metaFile, JSON.stringify(meta, null, 2));
    wrong = true;
  }
  // The expensive full walk (node_modules can hold 100 000 files) only happens when something is actually wrong.
  if (asRoot && wrong) await chownTree(dir, uid, gid ?? uid);
  return { dir, meta };
}

export async function readMeta(cfg, userId) {
  try {
    return JSON.parse(
      await fsp.readFile(path.join(wsPath(cfg, userId), ".vtl", "workspace.json"), "utf8"),
    );
  } catch {
    return null;
  }
}

export async function writeMeta(cfg, userId, patch) {
  const dir = wsPath(cfg, userId);
  const file = path.join(dir, ".vtl", "workspace.json");
  let meta = {};
  try {
    meta = JSON.parse(await fsp.readFile(file, "utf8"));
  } catch {
    /* new */
  }
  meta = { ...meta, ...patch };
  await fsp.writeFile(file, JSON.stringify(meta, null, 2));
  return meta;
}

export async function chownTree(dir, uid, gid) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    try {
      await fsp.chown(d, uid, gid);
    } catch {
      return;
    }
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) {
        try {
          await fsp.lchown(p, uid, gid);
        } catch {
          /* ignore */
        }
      } else if (e.isDirectory()) stack.push(p);
      else {
        try {
          await fsp.chown(p, uid, gid);
        } catch {
          /* ignore */
        }
      }
    }
  }
}

// Resolve a user-supplied relative path inside the workspace. Rejects absolute paths, '..' escapes, NUL bytes and symlinks that leave.
export async function resolveInside(root, rel = "", { mustExist = false, forWrite = false } = {}) {
  if (typeof rel !== "string" || rel.includes("\0")) throw bad("Invalid path");
  const clean = rel.replace(/^\/+/, "");
  const full = path.resolve(root, clean);
  if (full !== root && !full.startsWith(root + path.sep))
    throw forbidden("Path escapes your workspace");
  const parts = path.relative(root, full).split(path.sep).filter(Boolean);
  if (forWrite && parts.length && PROTECTED_NAMES.has(parts[0]))
    throw forbidden("This folder is managed by the lab and cannot be edited from here");
  // Walk the existing prefix and make sure no symlink points outside the workspace.
  const realRoot = await fsp.realpath(root);
  let cur = root;
  for (const part of parts) {
    cur = path.join(cur, part);
    let st;
    try {
      st = await fsp.lstat(cur);
    } catch (e) {
      if (e.code === "ENOENT") break;
      throw e;
    }
    if (st.isSymbolicLink()) {
      let target;
      try {
        target = await fsp.realpath(cur);
      } catch {
        throw forbidden("Broken link in path");
      }
      if (target !== realRoot && !target.startsWith(realRoot + path.sep))
        throw forbidden("A link in this path leads outside your workspace");
    }
  }
  if (mustExist) {
    try {
      await fsp.lstat(full);
    } catch {
      throw notFound("No such file or folder");
    }
  }
  return full;
}

export const toRel = (root, full) => path.relative(root, full).split(path.sep).join("/");

// Disk usage with a hard cap on entries visited so a pathological tree cannot stall the service.
export async function measureUsage(dir, { maxEntries = 400000, signal } = {}) {
  let bytes = 0;
  let files = 0;
  let dirs = 0;
  let truncated = false;
  const stack = [dir];
  let visited = 0;
  while (stack.length) {
    if (signal?.aborted) break;
    const d = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++visited > maxEntries) {
        truncated = true;
        stack.length = 0;
        break;
      }
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        dirs++;
        stack.push(p);
        continue;
      }
      try {
        const st = await fsp.lstat(p);
        bytes += st.blocks ? st.blocks * 512 : st.size;
        files++;
      } catch {
        /* vanished */
      }
    }
  }
  return { bytes, files, dirs, truncated };
}

export async function listDir(root, rel = "") {
  const full = await resolveInside(root, rel, { mustExist: true });
  const st = await fsp.stat(full);
  if (!st.isDirectory()) throw bad("Not a folder");
  const entries = await fsp.readdir(full, { withFileTypes: true });
  const out = [];
  for (const e of entries) {
    const p = path.join(full, e.name);
    let s;
    try {
      s = await fsp.lstat(p);
    } catch {
      continue;
    }
    const link = e.isSymbolicLink();
    let isDir = e.isDirectory();
    if (link) {
      try {
        isDir = (await fsp.stat(p)).isDirectory();
      } catch {
        /* broken */
      }
    }
    out.push({
      name: e.name,
      type: isDir ? "dir" : "file",
      size: isDir ? null : s.size,
      mtime: s.mtime.toISOString(),
      link,
      hidden: e.name.startsWith("."),
      heavy: e.name === "node_modules" || e.name === ".venv" || e.name === "__pycache__",
      mode: (s.mode & 0o777).toString(8),
      exec: !!(s.mode & 0o100) && !isDir,
    });
  }
  out.sort((a, b) =>
    a.type === b.type
      ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
      : a.type === "dir"
        ? -1
        : 1,
  );
  return { path: toRel(root, full), entries: out };
}

export async function listTemplates() {
  const out = [];
  let names = [];
  try {
    names = await fsp.readdir(TEMPLATES_DIR);
  } catch {
    return out;
  }
  for (const n of names.sort()) {
    const dir = path.join(TEMPLATES_DIR, n);
    let manifest;
    try {
      manifest = JSON.parse(await fsp.readFile(path.join(dir, "template.json"), "utf8"));
    } catch {
      continue;
    }
    const files = await walkFiles(dir);
    out.push({
      id: n,
      title: manifest.title,
      summary: manifest.summary,
      needs: manifest.needs || [],
      files: files.filter((f) => f !== "template.json").length,
      tags: manifest.tags || [],
    });
  }
  return out;
}

async function walkFiles(dir, base = dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walkFiles(p, base)));
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out;
}

// Copy a starter template to projects/<name> (never overwrites existing files).
export async function applyTemplate(cfg, userId, templateId, { name, uid, gid } = {}) {
  if (!/^[a-z0-9-]{1,40}$/.test(templateId)) throw bad("Unknown template");
  const src = path.join(TEMPLATES_DIR, templateId);
  if (!fs.existsSync(path.join(src, "template.json"))) throw notFound("Unknown template");
  const manifest = JSON.parse(await fsp.readFile(path.join(src, "template.json"), "utf8"));
  const { dir } = await ensureWorkspace(cfg, userId, { uid, gid });
  const projName = (name || templateId).replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 60) || templateId;
  const dest = path.join(dir, "projects", projName);
  if (fs.existsSync(dest)) throw bad(`projects/${projName} already exists. Choose another name.`);
  const files = await walkFiles(src);
  for (const f of files) {
    if (f === "template.json") continue;
    const to = path.join(dest, f);
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(path.join(src, f), to);
  }
  if (uid !== undefined && process.getuid?.() === 0) await chownTree(dest, uid, gid ?? uid);
  return {
    path: `projects/${projName}`,
    files: files.length - 1,
    needs: manifest.needs || [],
    run: manifest.run || null,
    git: !!manifest.git,
  };
}

export async function resetWorkspace(cfg, userId, { keepProjects = true } = {}) {
  const dir = wsPath(cfg, userId);
  if (!fs.existsSync(dir)) return { removed: [] };
  const removed = [];
  for (const e of await fsp.readdir(dir)) {
    if (e === ".vtl") continue;
    if (keepProjects && e === "projects") continue;
    await fsp.rm(path.join(dir, e), { recursive: true, force: true });
    removed.push(e);
  }
  await writeMeta(cfg, userId, { venv: null, resetAt: new Date().toISOString() });
  return { removed };
}
