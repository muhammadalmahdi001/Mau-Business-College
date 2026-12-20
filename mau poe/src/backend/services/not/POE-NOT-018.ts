import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";
export default defineService<
  {
    recipientId: string;
    template: string;
    entityId: string;
    windowKey?: string;
    sentKeys: string[];
  },
  { dedupeKey: string; send: boolean }
>(
  {
    code: "POE-NOT-018",
    name: "Prevent duplicate notifications during retries",
    roles: "any",
    covers: ["POE-OPS-013"],
  },
  ({ recipientId, template, entityId, windowKey = "", sentKeys }) => {
    const k = sha256Hex(`${recipientId}|${template}|${entityId}|${windowKey}`).slice(0, 32);
    return { dedupeKey: k, send: !sentKeys.includes(k) };
  },
);
