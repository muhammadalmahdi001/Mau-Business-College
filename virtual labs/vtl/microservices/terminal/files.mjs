// File operations behind the explorer and editor. Every path goes through resolveInside(): no '..', no absolute paths,
// no links leaving the workspace, nothing under .vtl. Writes are atomic (temp file + rename) and respect the disk quota.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { bad, conflict, forbidden, notFound, tooLarge } from "../_common/http.mjs";
import { listDir, resolveInside, toRel } from "./workspace.mjs";

const LANG = {
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".tsx": "typescript",
  ".json": "json",
  ".py": "python",
  ".ipynb": "json",
  ".md": "markdown",
  ".html": "html",
  ".css": "css",
  ".sql": "sql",
  ".sh": "shell",
  ".bash": "shell",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
  ".csv": "csv",
  ".txt": "text",
  ".xml": "xml",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".java": "java",
  ".go": "go",
  ".rs": "rust",
  ".r": "r",
  ".ini": "ini",
  ".cfg": "ini",
  ".env": "shell",
};
export const langOf = (name) =>
  LANG[path.extname(name).toLowerCase()] ||
  (["Makefile", "Dockerfile", ".bashrc", ".gitignore"].includes(name) ? "shell" : "text");

function looksBinary(buf) {
  const n = Math.min(buf.length, 8192);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

export class Files {
  constructor({ manager, audit }) {
    this.m = manager;
    this.audit = audit;
  }

  async root(user) {
    const { ensureWorkspace } = await import("./workspace.mjs");
    const ids = this.m.ids(user);
    const { dir } = await ensureWorkspace(this.m.cfg, user.id, ids);
    return { dir, ...ids };
  }

  // mkdir -p that gives every folder it creates to the learner. (fsp.mkdir recursive leaves the parents owned by the service,
  // and the learner's shell then cannot create files in them.)
  async #mkdirp(full, root, ids) {
    const rel = path.relative(root, full);
    if (!rel || rel.startsWith("..")) return;
    let cur = root;
    for (const part of rel.split(path.sep)) {
      cur = path.join(cur, part);
      try {
        await fsp.mkdir(cur);
        await this.#own(cur, ids);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    }
  }

  async #own(p, ids) {
    if (process.getuid?.() === 0) {
      try {
        await fsp.chown(p, ids.uid, ids.gid);
      } catch {
        /* best effort */
      }
    }
  }

  async list(user, rel) {
    const { dir } = await this.root(user);
    return listDir(dir, rel || "");
  }

  async read(user, rel) {
    const { dir } = await this.root(user);
    const full = await resolveInside(dir, rel, { mustExist: true });
    const st = await fsp.stat(full);
    if (st.isDirectory()) throw bad("That is a folder");
    const limit = this.m.cfg.editLimitKb * 1024;
    if (st.size > limit)
      return {
        path: toRel(dir, full),
        size: st.size,
        tooLarge: true,
        limit,
        language: langOf(path.basename(full)),
      };
    const buf = await fsp.readFile(full);
    if (looksBinary(buf))
      return { path: toRel(dir, full), size: st.size, binary: true, language: "binary" };
    return {
      path: toRel(dir, full),
      size: st.size,
      mtime: st.mtime.toISOString(),
      language: langOf(path.basename(full)),
      content: buf.toString("utf8"),
      etag: `${st.mtimeMs}-${st.size}`,
    };
  }

  async write(user, rel, content, { etag, create = true } = {}) {
    if (typeof content !== "string") throw bad("content must be text");
    const bytes = Buffer.byteLength(content);
    if (bytes > this.m.cfg.editLimitKb * 1024)
      throw tooLarge(
        `The editor saves files up to ${this.m.cfg.editLimitKb} KB. Use the terminal for bigger files.`,
      );
    this.m.requireNotOverQuota(user, bytes);
    const { dir, ...ids } = await this.root(user);
    const full = await resolveInside(dir, rel, { forWrite: true });
    if (full === dir) throw bad("Give a file name");
    let existing = null;
    try {
      existing = await fsp.stat(full);
    } catch {
      /* new file */
    }
    if (existing?.isDirectory()) throw bad("That is a folder");
    if (!existing && !create) throw notFound("No such file");
    if (existing && etag && etag !== `${existing.mtimeMs}-${existing.size}`)
      throw conflict(
        "This file changed since you opened it (perhaps from the terminal). Reload it or save under another name.",
      );
    await this.#mkdirp(path.dirname(full), dir, ids);
    const tmp = `${full}.vtl-tmp-${process.pid}`;
    await fsp.writeFile(tmp, content, { mode: existing ? existing.mode & 0o777 : 0o644 });
    await fsp.rename(tmp, full);
    await this.#own(full, ids);
    const st = await fsp.stat(full);
    this.audit.write(user.id, "file.write", toRel(dir, full), { bytes });
    return {
      path: toRel(dir, full),
      size: st.size,
      etag: `${st.mtimeMs}-${st.size}`,
      created: !existing,
    };
  }

  async mkdir(user, rel) {
    const { dir, ...ids } = await this.root(user);
    const full = await resolveInside(dir, rel, { forWrite: true });
    if (full === dir) throw bad("Give a folder name");
    if (fs.existsSync(full)) throw conflict("Already exists");
    await this.#mkdirp(full, dir, ids);
    return { path: toRel(dir, full) };
  }

  async move(user, from, to, { copy = false } = {}) {
    const { dir, ...ids } = await this.root(user);
    const a = await resolveInside(dir, from, { mustExist: true, forWrite: !copy });
    const b = await resolveInside(dir, to, { forWrite: true });
    if (a === dir || b === dir) throw bad("Cannot move the workspace root");
    if (b === a || b.startsWith(a + path.sep)) throw bad("Cannot move a folder into itself");
    if (fs.existsSync(b)) throw conflict("The destination already exists");
    await this.#mkdirp(path.dirname(b), dir, ids);
    if (copy) {
      this.m.requireNotOverQuota(user);
      await fsp.cp(a, b, {
        recursive: true,
        errorOnExist: true,
        force: false,
        verbatimSymlinks: true,
      });
    } else await fsp.rename(a, b);
    await this.#own(b, ids);
    this.audit.write(user.id, copy ? "file.copy" : "file.move", toRel(dir, a), {
      to: toRel(dir, b),
    });
    return { path: toRel(dir, b) };
  }

  async remove(user, rel) {
    const { dir } = await this.root(user);
    const full = await resolveInside(dir, rel, { mustExist: true, forWrite: true });
    if (full === dir) throw forbidden("Cannot delete the workspace root");
    const top = path.relative(dir, full).split(path.sep)[0];
    if (top === "projects" && full === path.join(dir, "projects"))
      throw forbidden("Cannot delete the projects folder itself");
    await fsp.rm(full, { recursive: true, force: true });
    this.audit.write(user.id, "file.delete", toRel(dir, full), {});
    this.m.usage.delete(user.id);
    return { deleted: toRel(dir, full) };
  }

  async chmodExec(user, rel, on) {
    const { dir } = await this.root(user);
    const full = await resolveInside(dir, rel, { mustExist: true, forWrite: true });
    const st = await fsp.stat(full);
    if (st.isDirectory()) throw bad("Folders cannot be marked executable");
    await fsp.chmod(full, on ? (st.mode & 0o777) | 0o111 : st.mode & 0o777 & ~0o111);
    return { path: toRel(dir, full), exec: !!on };
  }

  async upload(user, relDir, name, body) {
    if (!name || /[/\\\0]/.test(name) || name === "." || name === "..")
      throw bad("Invalid file name");
    const limit = this.m.cfg.uploadLimitMb * 1048576;
    if (body.length > limit)
      throw tooLarge(`Uploads are limited to ${this.m.cfg.uploadLimitMb} MB`);
    this.m.requireNotOverQuota(user, body.length);
    const { dir, ...ids } = await this.root(user);
    const folder = await resolveInside(dir, relDir || "projects", { forWrite: true });
    await this.#mkdirp(folder, dir, ids);
    const full = path.join(folder, name);
    if (fs.existsSync(full)) throw conflict(`${name} already exists in that folder`);
    await fsp.writeFile(full, body, { mode: 0o644 });
    await this.#own(full, ids);
    this.audit.write(user.id, "file.upload", toRel(dir, full), { bytes: body.length });
    return { path: toRel(dir, full), size: body.length };
  }

  // Streams a file as-is or a folder as .tar.gz. Returns { stream, name, type, size? } for the HTTP layer to pipe.
  async download(user, rel) {
    const { dir } = await this.root(user);
    const full = await resolveInside(dir, rel, { mustExist: true });
    const st = await fsp.stat(full);
    if (!st.isDirectory())
      return {
        stream: fs.createReadStream(full),
        name: path.basename(full),
        type: "application/octet-stream",
        size: st.size,
      };
    const parent = path.dirname(full);
    const base = path.basename(full);
    const child = spawn(
      "tar",
      [
        "-czf",
        "-",
        "--exclude=node_modules",
        "--exclude=.venv",
        "--exclude=__pycache__",
        "-C",
        parent,
        base,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    return {
      stream: child.stdout,
      name: `${base}.tar.gz`,
      type: "application/gzip",
      kill: () => child.kill("SIGKILL"),
    };
  }

  // File-name search and (optional) content search. Skips heavy folders, binaries and big files. Bounded work.
  async search(user, q, { content = false, limit = 60 } = {}) {
    if (typeof q !== "string" || q.length < 2 || q.length > 80)
      throw bad("Search text must be 2 to 80 characters");
    const { dir } = await this.root(user);
    const needle = q.toLowerCase();
    const hits = [];
    let visited = 0;
    const SKIP = new Set([
      "node_modules",
      ".venv",
      ".cache",
      ".npm",
      ".npm-global",
      ".local",
      "__pycache__",
      ".git",
      ".vtl",
    ]);
    const stack = [dir];
    while (stack.length && hits.length < limit && visited < 60000) {
      const d = stack.pop();
      let entries;
      try {
        entries = await fsp.readdir(d, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        visited++;
        const p = path.join(d, e.name);
        if (e.isDirectory()) {
          if (!SKIP.has(e.name)) stack.push(p);
          if (e.name.toLowerCase().includes(needle))
            hits.push({ path: toRel(dir, p), type: "dir" });
          continue;
        }
        if (!e.isFile()) continue;
        if (e.name.toLowerCase().includes(needle))
          hits.push({ path: toRel(dir, p), type: "file", match: "name" });
        else if (content) {
          try {
            const st = await fsp.stat(p);
            if (st.size > 400000) continue;
            const buf = await fsp.readFile(p);
            if (looksBinary(buf)) continue;
            const text = buf.toString("utf8");
            const i = text.toLowerCase().indexOf(needle);
            if (i >= 0) {
              const line = text.slice(0, i).split("\n").length;
              hits.push({
                path: toRel(dir, p),
                type: "file",
                match: "content",
                line,
                preview: text.slice(Math.max(0, i - 30), i + 70).replace(/\s+/g, " "),
              });
            }
          } catch {
            /* unreadable */
          }
        }
        if (hits.length >= limit) break;
      }
    }
    return { query: q, hits, truncated: hits.length >= limit || visited >= 60000 };
  }
}
