// A38 FIL030 — video transcoding. Queues a transcode of an uploaded video to a 720p H.264/AAC MP4 (fast-start) beside the original, so lessons play on slow connections. The worker runs `ffmpeg` with a fixed
// argument list (no shell, so a file name cannot inject commands) and a 20-minute limit. It needs ffmpeg installed on the server; without it the job fails with that reason. Black.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { enqueue, registerRunner } from "./media-job-queue-service.js";
import { resolveStoragePath } from "./media-storage.js";
import { ffmpegArgs } from "./a38-lib-rules.js";
export const queue = (actor: { id: string; role: string }, assetId: string, height = 720) =>
  enqueue(actor, assetId, "video_transcode", {
    height: [360, 480, 720, 1080].includes(height) ? height : 720,
  });
registerRunner(
  "video_transcode",
  (job, asset) =>
    new Promise((resolve, reject) => {
      const src = resolveStoragePath(asset.storageKey);
      if (!src || !fs.existsSync(src))
        return reject(new Error("The original file is not on this server."));
      const out = `${src}.${job.params.height ?? 720}p.mp4`,
        p = spawn("ffmpeg", ffmpegArgs(src, out, Number(job.params.height ?? 720)), {
          stdio: ["ignore", "ignore", "pipe"],
        });
      let err = "";
      const kill = setTimeout(() => {
        p.kill("SIGKILL");
        reject(new Error("Transcoding took longer than 20 minutes."));
      }, 20 * 60_000);
      p.stderr.on("data", (d: Buffer) => {
        err = (err + d.toString()).slice(-400);
      });
      p.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(kill);
        reject(
          new Error(e.code === "ENOENT" ? "ffmpeg is not installed on the server." : e.message),
        );
      });
      p.on("close", (code) => {
        clearTimeout(kill);
        code === 0
          ? resolve({
              variant: `${asset.storageKey}.${job.params.height ?? 720}p.mp4`,
              bytes: fs.statSync(out).size,
            })
          : reject(new Error(`ffmpeg failed: ${err.trim().split("\n").pop()}`));
      });
    }),
);
