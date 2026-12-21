// A9 (STU031) — the student's digital portfolio. Rules shared by create and edit.
// Fixed here: a link was only checked with zod's url(), which accepts "javascript:" and "data:" addresses, and the page
// rendered it straight into an <a href> (a stored script link on a page employers may open); items could not be edited;
// there was no cap on how many items one account could hold.
// Pure functions, no database imports.
import { z } from "zod/v3";
import { LINK_MAX, safeWebLink } from "./web-link.js";
import { MAX_PORTFOLIO_FILES } from "./portfolio-review-rules.js";

export { safeWebLink };

export const PORTFOLIO_CATEGORIES = [
  "project",
  "competency",
  "badge",
  "research",
  "attachment",
  "reflection",
  "other",
] as const; // A23 (PORT009): reflection entries
export const PORTFOLIO_MAX_ITEMS = 200;

const link = z
  .string()
  .trim()
  .max(LINK_MAX)
  .refine((v) => v === "" || safeWebLink(v) !== null, {
    message: "Use a web address starting with http:// or https://.",
  })
  .transform((v) => (v === "" ? null : safeWebLink(v)));

export const portfolioCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).optional(),
  category: z.enum(PORTFOLIO_CATEGORIES),
  linkUrl: link.optional(),
  competencyId: z.string().min(1).max(60).optional(), // A23 (PORT003): ties an item to a competency section
  fileAssetIds: z.array(z.string().min(1).max(60)).max(MAX_PORTFOLIO_FILES).optional(), // A23 (PORT004)
});

export const portfolioUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    category: z.enum(PORTFOLIO_CATEGORIES).optional(),
    linkUrl: link.nullable().optional(),
    competencyId: z.string().min(1).max(60).nullable().optional(),
    fileAssetIds: z.array(z.string().min(1).max(60)).max(MAX_PORTFOLIO_FILES).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to change." });

/** First problem in a failed parse, in plain words. */
export function portfolioProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue?.path[0] === "linkUrl") return issue.message;
  if (issue?.path[0] === "fileAssetIds")
    return `Attach at most ${MAX_PORTFOLIO_FILES} files to one item.`;
  if (issue?.path[0] === "category")
    return `Choose a category: ${PORTFOLIO_CATEGORIES.join(", ")}.`;
  return "Give the item a title (up to 160 characters) and a category.";
}

export function portfolioFull(count: number): boolean {
  return count >= PORTFOLIO_MAX_ITEMS;
}
