import { defineService } from "../../core/service";
export default defineService<
  { measuredKbps: number; fileBytes: number; connectionDrops24h?: number; metered?: boolean },
  { chunkBytes: number; parallel: number; estimatedMinutes: number; advice: string[] }
>(
  {
    code: "POE-ACC-008",
    name: "Support low-bandwidth workflows",
    roles: "any",
    covers: ["POE-ACC-007"],
  },
  ({ measuredKbps, fileBytes, connectionDrops24h = 0, metered }) => {
    const kb = Math.max(measuredKbps, 8);
    const chunk = kb < 256 ? 256 * 1024 : kb < 2048 ? 1024 * 1024 : 4 * 1024 * 1024;
    const parallel = kb < 512 || connectionDrops24h > 3 ? 1 : kb < 4096 ? 2 : 4;
    const mins = Math.ceil((fileBytes * 8) / (kb * 1000) / 60);
    const adv: string[] = [];
    if (kb < 256) adv.push("Very slow connection: use small chunks and expect to resume");
    if (connectionDrops24h > 3)
      adv.push(
        "Connection is unstable: uploads will resume automatically from the last confirmed chunk",
      );
    if (metered && fileBytes > 50 * 1024 * 1024)
      adv.push(
        "Large file on a metered connection: consider uploading on Wi-Fi or submitting a smaller derivative with the original held by the trainer",
      );
    if (mins > 60) adv.push("This will take over an hour: upload can be paused and resumed");
    return { chunkBytes: chunk, parallel, estimatedMinutes: mins, advice: adv };
  },
);
