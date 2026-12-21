// B4 executive desks: DIR-007 budget use by department.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as dept from "../lib/b4-exec-department-service.js";

export const registryB4ExecutiveRouter = Router();
const r = registryB4ExecutiveRouter;
const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const TAG = [...EXEC, "FINANCE_OFFICER", "ACCOUNTANT"] as const;

ep(r, "get", "/budget/periods", TAG, null, ({ actor }) => dept.periods(actor));
ep(r, "get", "/budget/departments", TAG, null, ({ actor }) => dept.departments(actor));
ep(r, "get", "/budget/by-department", TAG, null, ({ actor, q }) =>
  dept.board(actor, q("period") ?? ""),
);
ep(r, "get", "/budget/untagged", TAG, null, ({ actor, q }) =>
  dept.untagged(actor, q("period") ?? ""),
);
ep(
  r,
  "post",
  "/budget/tag",
  TAG,
  z.object({
    expenseIds: z.array(z.string()).min(1).max(200),
    department: z.string().min(1).max(120),
  }),
  ({ actor, body }) => dept.tag(actor, body.expenseIds, body.department),
  200,
);
ep(
  r,
  "post",
  "/budget/tag-suggested",
  TAG,
  z.object({ period: z.string() }),
  ({ actor, body }) => dept.tagBySuggestion(actor, body.period),
  200,
);
