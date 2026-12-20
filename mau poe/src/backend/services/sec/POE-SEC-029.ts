import { defineService, forbidden } from "../../core/service";
export default defineService<
  { visibility?: string; sharedWith?: string[]; publicLink?: boolean },
  { visibility: "private" | "shared"; sharedWith: string[] }
>(
  {
    code: "POE-SEC-029",
    name: "Prevent evidence from being publicly accessible by default",
    roles: "any",
  },
  ({ visibility, sharedWith = [], publicLink }) => {
    if (publicLink || visibility === "public")
      throw forbidden("public visibility is not supported for evidence");
    return {
      visibility: sharedWith.length ? "shared" : "private",
      sharedWith: [...new Set(sharedWith)],
    };
  },
);
