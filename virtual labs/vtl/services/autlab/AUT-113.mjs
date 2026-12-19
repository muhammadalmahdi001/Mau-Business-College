import fs from "node:fs";
import path from "node:path";
import { svc, f } from "../../core/define.mjs";
import { need, sha } from "../../core/util.mjs";
export default svc({
  id: "AUT-113",
  lab: "AUTLAB",
  title: "Backup, verify, restore & prune with SHA-256 manifest",
  summary:
    "Writes a point-in-time snapshot of every data namespace with a per-file SHA-256 manifest, verifies a snapshot against its manifest (detecting corruption or tampering), restores it (dry-run by default) and prunes old snapshots keeping the newest N.",
  actor: "admin",
  stateful: true,
  fields: [
    f("action", "text", "backup", "backup | verify | restore | list | prune", [
      "backup",
      "verify",
      "restore",
      "list",
      "prune",
    ]),
    f("snapshot", "text", "", "snapshot name for verify/restore (blank = newest)"),
    f("confirmRestore", "text", "no", "yes | no", ["yes", "no"]),
    f("keep", "number", 7),
  ],
  auto: { every: "1d", input: { action: "backup" } },
  run(i, ctx) {
    const root = path.join(ctx.store.dir, "_backups");
    fs.mkdirSync(root, { recursive: true });
    const list = () =>
        fs
          .readdirSync(root)
          .filter((x) => /^snap-/.test(x))
          .sort(),
      files = () => fs.readdirSync(ctx.store.dir).filter((x) => x.endsWith(".json"));
    if (i.action === "list")
      return {
        snapshots: list().map((n) => {
          const m = JSON.parse(fs.readFileSync(path.join(root, n, "manifest.json"), "utf8"));
          return { name: n, files: m.files.length, createdAt: m.createdAt, auditHead: m.auditHead };
        }),
      };
    if (i.action === "backup") {
      let name = "snap-" + ctx.now().toISOString().replace(/[:.]/g, "-");
      for (let n = 2; fs.existsSync(path.join(root, name)); n++)
        name = name.replace(/(-\d+)?$/, "") + "-" + n;
      const d = path.join(root, name);
      fs.mkdirSync(d);
      const fl = files().map((x) => {
          const b = fs.readFileSync(path.join(ctx.store.dir, x));
          fs.writeFileSync(path.join(d, x), b);
          return { file: x, bytes: b.length, sha256: sha(b.toString("latin1")) };
        }),
        head = ctx.store.verifyAudit().head || "GENESIS";
      fs.writeFileSync(
        path.join(d, "manifest.json"),
        JSON.stringify(
          { name, createdAt: ctx.now().toISOString(), auditHead: head, files: fl },
          null,
          1,
        ),
      );
      const auditCopy = ctx.store.auditFile;
      if (fs.existsSync(auditCopy)) fs.copyFileSync(auditCopy, path.join(d, "_audit.jsonl"));
      ctx.audit("backup.create", name, { files: fl.length });
      return {
        created: name,
        files: fl.length,
        bytes: fl.reduce((a, b) => a + b.bytes, 0),
        auditHead: head,
      };
    }
    if (i.action === "prune") {
      need(i.keep >= 1, "keep>=1");
      const all = list(),
        del = all.slice(0, Math.max(0, all.length - i.keep));
      for (const n of del) fs.rmSync(path.join(root, n), { recursive: true, force: true });
      return { kept: all.length - del.length, deleted: del };
    }
    const name = i.snapshot || list().at(-1);
    need(name && fs.existsSync(path.join(root, name)), "no snapshot found: run backup first");
    const d = path.join(root, name),
      man = JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")),
      bad = [];
    for (const x of man.files) {
      const p = path.join(d, x.file);
      if (!fs.existsSync(p)) bad.push({ file: x.file, problem: "missing" });
      else if (sha(fs.readFileSync(p).toString("latin1")) !== x.sha256)
        bad.push({ file: x.file, problem: "hash mismatch: corrupted or altered" });
    }
    if (i.action === "verify")
      return { snapshot: name, files: man.files.length, intact: !bad.length, problems: bad };
    need(i.action === "restore", "action must be backup|verify|restore|list|prune");
    need(
      !bad.length,
      `Refusing to restore a damaged snapshot: ${bad.map((b) => `${b.file} ${b.problem}`).join("; ")}`,
    );
    if (i.confirmRestore !== "yes")
      return {
        snapshot: name,
        dryRun: true,
        wouldRestore: man.files.map((x) => x.file),
        instruction:
          "Stop the server, then re-run with confirmRestore=yes (a restore replaces current data; a pre-restore snapshot is taken first).",
      };
    this_pre: {
      const pre = "snap-prerestore-" + Date.now(),
        pd = path.join(root, pre);
      fs.mkdirSync(pd);
      for (const x of files()) fs.copyFileSync(path.join(ctx.store.dir, x), path.join(pd, x));
      fs.writeFileSync(
        path.join(pd, "manifest.json"),
        JSON.stringify({
          name: pre,
          createdAt: ctx.now().toISOString(),
          auditHead: null,
          files: [],
        }),
      );
    }
    for (const x of man.files)
      fs.copyFileSync(path.join(d, x.file), path.join(ctx.store.dir, x.file));
    return {
      restored: man.files.length,
      snapshot: name,
      warning: "Restart the service: in-memory caches still hold the old data.",
    };
  },
});
