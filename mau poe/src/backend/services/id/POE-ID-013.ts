import { defineService } from "../../core/service";
import { PROTECTED } from "./POE-ID-012";
export default defineService<{ fields: string[] }, { allowed: boolean; blocked: string[] }>(
  {
    code: "POE-ID-013",
    name: "Prevent unauthorised alteration of candidate identifiers",
    roles: "any",
  },
  ({ fields }, ctx) => {
    const privileged = ctx.actor.roles.some((r) => r === "registrar" || r === "system_admin");
    const blocked = fields.filter((f) => PROTECTED.includes(f) && !privileged);
    return { allowed: blocked.length === 0, blocked };
  },
);
