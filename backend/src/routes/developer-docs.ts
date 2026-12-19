import { Router } from "express";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";

// A20 (DEV001/DEV002): the generated API schema, served to the people who integrate with the portal.
export const developerDocsRouter = Router();

const SPEC = fileURLToPath(new URL("../../contracts/openapi.json", import.meta.url));

developerDocsRouter.get(
  "/openapi.json",
  requireAuth,
  requireRole("ICT_ADMIN", "SUPER_ADMIN"),
  async (_req: AuthedRequest, res) => {
    try {
      res.type("application/json").send(await readFile(SPEC, "utf8"));
    } catch {
      res
        .status(404)
        .json({
          message: "The API schema has not been generated. Run `npm run docs:openapi` in backend/.",
          code: "SCHEMA_MISSING",
        });
    }
  },
);
