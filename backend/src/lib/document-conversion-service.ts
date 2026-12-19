// A38 FIL031 — document conversion. Queues conversion of a Word, PowerPoint or Excel file to PDF so every device can read it; the worker runs LibreOffice headless (`soffice --convert-to pdf`) with a fixed
// argument list in a temporary profile and a 5-minute limit, then stores the PDF beside the original. Needs LibreOffice on the server; without it the job fails with that reason. Black.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { enqueue, registerRunner } from "./media-job-queue-service.js";
import { resolveStoragePath } from "./media-storage.js";
export const queue = (actor: { id: string; role: string }, assetId: string) =>
  enqueue(actor, assetId, "doc_convert", { to: "pdf" });
registerRunner(
  "doc_convert",
  (job, asset) =>
    new Promise((resolve, reject) => {
      const src = resolveStoragePath(asset.storageKey);
      if (!src || !fs.existsSync(src))
        return reject(new Error("The original file is not on this server."));
      const dir = path.dirname(src),
        tmp = fs.mkdtempSync(path.join(dir, ".conv-")),
        copy = path.join(
          tmp,
          `in${path
            .extname(asset.originalName)
            .toLowerCase()
            .replace(/[^.a-z0-9]/g, "")}`,
        );
      fs.copyFileSync(src, copy);
      const p = spawn(
          "soffice",
          [
            "--headless",
            "--norestore",
            `-env:UserInstallation=file://${tmp}/profile`,
            "--convert-to",
            "pdf",
            "--outdir",
            tmp,
            copy,
          ],
          { stdio: "ignore" },
        ),
        kill = setTimeout(() => {
          p.kill("SIGKILL");
          reject(new Error("Conversion took longer than 5 minutes."));
        }, 5 * 60_000),
        clean = () => fs.rmSync(tmp, { recursive: true, force: true });
      p.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(kill);
        clean();
        reject(
          new Error(
            e.code === "ENOENT"
              ? "LibreOffice (soffice) is not installed on the server."
              : e.message,
          ),
        );
      });
      p.on("close", () => {
        clearTimeout(kill);
        const pdf = path.join(tmp, "in.pdf");
        if (!fs.existsSync(pdf)) {
          clean();
          return reject(new Error("LibreOffice could not convert this file."));
        }
        fs.copyFileSync(pdf, `${src}.pdf`);
        const bytes = fs.statSync(`${src}.pdf`).size;
        clean();
        resolve({ variant: `${asset.storageKey}.pdf`, bytes });
      });
    }),
);
