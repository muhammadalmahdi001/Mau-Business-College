// A33 — shared route plumbing: one place for the error shape, role sets and a thin "validated endpoint" helper.
import { isArchived } from "../lib/course-archival-management-service.js"; // A39 ADM032
import type { Router } from "express";
import { z, type ZodTypeAny } from "zod/v3";
import { requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { canTeachCourse } from "../lib/course-access.js";

export const OFFICE = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"] as const;
export const TEACH = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR"] as const;
export const OVERSIGHT = [...OFFICE, "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD"] as const;
export const STAFF_ALL = [...TEACH, ...OVERSIGHT] as const;
export const date = z
  .string()
  .datetime()
  .transform((v) => new Date(v));
export const actorOf = (r: AuthedRequest) => ({ id: r.user!.id, role: r.user!.role });
export function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  if (status === 500) console.error(err);
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
type Ctx<S extends ZodTypeAny> = {
  req: AuthedRequest;
  res: any;
  body: z.infer<S>;
  id: string;
  q: (k: string) => string | undefined;
  actor: { id: string; role: string };
};
/** Register an endpoint: auth + roles + zod body validation + uniform errors. Handler returns the JSON to send (status 201 for POST unless `status` given). */
export function ep<S extends ZodTypeAny>(
  router: Router,
  method: "get" | "post" | "put" | "delete",
  path: string,
  roles: readonly string[],
  schema: S | null,
  run: (c: Ctx<S>) => unknown,
  status?: number,
) {
  (router as any)[method](
    path,
    requireAuth,
    ...(roles.length ? [requireRole(...(roles as never[]))] : []),
    async (req: AuthedRequest, res: any) => {
      try {
        let body: unknown = undefined;
        if (schema) {
          const p = schema.safeParse(req.body ?? {});
          if (!p.success)
            return res
              .status(400)
              .json({
                message:
                  p.error.issues[0]?.message && p.error.issues[0].path.length
                    ? `Check "${p.error.issues[0].path.join(".")}": ${p.error.issues[0].message}`
                    : "Complete the form.",
              });
          body = p.data;
        }
        const out = await run({
          req,
          res,
          body: body as z.infer<S>,
          id: String(req.params.id ?? ""),
          q: (k) => (req.query[k] ? String(req.query[k]) : undefined),
          actor: actorOf(req),
        });
        if (!res.headersSent) res.status(status ?? (method === "post" ? 201 : 200)).json(out);
      } catch (e) {
        sendError(res, e);
      }
    },
  );
}
export async function requireTeaches(actor: { id: string; role: string }, courseId: string) {
  if (
    (OFFICE as readonly string[]).includes(actor.role) ||
    (await canTeachCourse(actor, courseId))
  ) {
    if (!(OFFICE as readonly string[]).includes(actor.role) && (await isArchived(courseId)))
      throw Object.assign(new Error("This course is archived and read-only."), { status: 423 });
    return;
  } // A39 ADM032
  throw Object.assign(new Error("You don't teach this course."), { status: 403 });
}
