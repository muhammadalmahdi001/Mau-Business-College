// @ts-check
// INT-168: size-based rotating file sink for the JSON logger (MAU_LOG_FILE, MAU_LOG_MAX_BYTES, MAU_LOG_KEEP).
// app.log -> app.log.1 -> app.log.2 ... the oldest beyond `keep` is deleted. Synchronous appends: log lines are small and a crash
// must not lose the line that explains it.
import { appendFileSync, statSync, renameSync, existsSync, rmSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
export class RotatingFile {
  constructor(path, { maxBytes = 10 * 1024 * 1024, keep = 5 } = {}) {
    this.path = path;
    this.max = maxBytes;
    this.keep = Math.max(1, keep);
    mkdirSync(dirname(path), { recursive: true });
    this.size = existsSync(path) ? statSync(path).size : 0;
  }
  write(line) {
    const data = line.endsWith("\n") ? line : line + "\n";
    if (this.size > 0 && this.size + Buffer.byteLength(data) > this.max) this.rotate();
    appendFileSync(this.path, data);
    this.size += Buffer.byteLength(data);
  }
  rotate() {
    rmSync(`${this.path}.${this.keep}`, { force: true });
    for (let i = this.keep - 1; i >= 1; i--)
      if (existsSync(`${this.path}.${i}`)) renameSync(`${this.path}.${i}`, `${this.path}.${i + 1}`);
    if (existsSync(this.path)) renameSync(this.path, `${this.path}.1`);
    this.size = 0;
  }
}
