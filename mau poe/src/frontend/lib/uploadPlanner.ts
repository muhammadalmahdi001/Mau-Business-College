export interface ChunkPlan {
  index: number;
  start: number;
  end: number;
  bytes: number;
}
/** Splits a file of `total` bytes into chunks, matching the server's POE-EVID-038 expectations (last chunk carries the remainder). */
export function planChunks(total: number, chunkSize: number): ChunkPlan[] {
  if (total <= 0 || chunkSize <= 0) throw new Error("invalid sizes");
  const n = Math.ceil(total / chunkSize);
  return Array.from({ length: n }, (_, index) => {
    const start = index * chunkSize;
    const end = Math.min(total, start + chunkSize);
    return { index, start, end, bytes: end - start };
  });
}
/** Only the chunks the server still reports as missing, so a dropped connection resumes instead of restarting (low-bandwidth friendly). */
export const chunksToSend = (plan: ChunkPlan[], missing: number[]) =>
  plan.filter((c) => missing.includes(c.index));
export const firstBytes = async (file: any, n = 16): Promise<number[]> =>
  Array.from(new Uint8Array(await file.slice(0, n).arrayBuffer()));
export async function sha256Hex(buf: any): Promise<string> {
  const d = await (globalThis as any).crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
