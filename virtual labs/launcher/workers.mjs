// @ts-check
// INT-180 (PRD-OPS-11): which VBL background workers the launcher starts. VBL ships four of them as separate processes (webhook delivery,
// e-mail, portal sync, roster import). They are listed in MAU_VBL_WORKERS (comma separated; default "webhooks" in production, none in
// demo mode), each one starts ONLY when its own prerequisites are configured, and every skipped worker says why. Pure function: the launcher
// spawns what it returns, and the tests call it directly.
import { join } from "node:path";
export const KNOWN = ["webhooks", "email", "sync", "sis"];
export function planWorkers(E, { prod, root, data }) {
  const want = (E.MAU_VBL_WORKERS === undefined ? (prod ? "webhooks" : "") : E.MAU_VBL_WORKERS)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    start = [],
    skipped = [];
  const base = {
      VBL_SECRET: E.MAU_VBL_SECRET,
      VBL_DB: E.VBL_DB || join(data, "vbl", "vbl.db"),
      PYTHONDONTWRITEBYTECODE: "1",
      ...(prod ? { VBL_DATA_KEY: E.VBL_DATA_KEY || "" } : {}),
    },
    cwd = join(root, "vbl", "backend"),
    cmd = E.MAU_PYTHON || "python3";
  const defs = {
    webhooks: { args: ["tools/webhook_worker.py", "--interval", "5"], need: [], env: {} },
    email: {
      args: ["tools/email_worker.py", "--interval", String(+E.MAU_EMAIL_INTERVAL_SEC || 10)],
      need: [["SMTP_HOST", "SMTP_HOST is not set (the e-mail worker sends over SMTP)"]],
      env: {
        SMTP_HOST: E.SMTP_HOST,
        SMTP_PORT: E.SMTP_PORT,
        SMTP_USER: E.SMTP_USER,
        SMTP_PASSWORD: E.SMTP_PASSWORD,
        SMTP_STARTTLS: E.SMTP_STARTTLS,
      },
    },
    sync: {
      args: ["tools/sync_worker.py", "--interval", String(+E.MAU_SYNC_INTERVAL_SEC || 30)],
      need: [
        ["PORTAL_WEBHOOK_URL", "PORTAL_WEBHOOK_URL is not set (where VBL delivers to the portal)"],
        ["VBL_WEBHOOK_SECRET", "VBL_WEBHOOK_SECRET is not set"],
      ],
      env: { PORTAL_WEBHOOK_URL: E.PORTAL_WEBHOOK_URL, VBL_WEBHOOK_SECRET: E.VBL_WEBHOOK_SECRET },
    },
    sis: {
      args: ["tools/sis_worker.py", "--interval", String(+E.MAU_SIS_INTERVAL_SEC || 900)],
      need: [
        ["VBL_SIS_DROP_DIR", "VBL_SIS_DROP_DIR is not set (folder the roster CSVs arrive in)"],
      ],
      env: { VBL_SIS_DROP_DIR: E.VBL_SIS_DROP_DIR },
    },
  };
  for (const n of [...new Set(want)]) {
    if (!KNOWN.includes(n)) {
      skipped.push({ name: n, reason: `unknown worker (known: ${KNOWN.join(", ")})` });
      continue;
    }
    if (!prod) {
      skipped.push({
        name: n,
        reason:
          "demo VBL keeps its database in memory, so a separate worker has nothing to read (use --mode production)",
      });
      continue;
    }
    const miss = defs[n].need.find(([k]) => !E[k]);
    if (miss) {
      skipped.push({ name: n, reason: miss[1] });
      continue;
    }
    start.push({
      name: `vbl-${n}`,
      worker: true,
      cwd,
      cmd,
      args: defs[n].args,
      env: Object.fromEntries(
        Object.entries({ ...base, ...defs[n].env }).filter(([, v]) => v !== undefined),
      ),
    });
  }
  return { start, skipped };
}
