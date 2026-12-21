// A9 (STU018) — the private study journal (Knowledge notebook). Rules in one place so create, edit and list agree.
// Before: no edit, no length limit, no search, and a unit id that did not exist crashed the insert (500).
// Pure functions, no database imports.
import { z } from "zod/v3";

import {
  JOURNAL_CONTENT_MAX,
  JOURNAL_MAX_ENTRIES,
  JOURNAL_TITLE_MAX,
} from "./study-journal-rules.js";

export {
  filterJournal,
  journalFull,
  JOURNAL_CONTENT_MAX,
  JOURNAL_MAX_ENTRIES,
  JOURNAL_TITLE_MAX,
} from "./study-journal-rules.js";

export const journalCreateSchema = z.object({
  title: z.string().trim().min(1).max(JOURNAL_TITLE_MAX),
  content: z.string().trim().min(1).max(JOURNAL_CONTENT_MAX),
  unitId: z.string().trim().min(1).optional().nullable(),
  sourceType: z.enum(["manual", "ai_tutor"]).default("manual"),
});

export const journalUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(JOURNAL_TITLE_MAX).optional(),
    content: z.string().trim().min(1).max(JOURNAL_CONTENT_MAX).optional(),
    unitId: z.string().trim().min(1).nullable().optional(),
  })
  .refine((v) => v.title !== undefined || v.content !== undefined || v.unitId !== undefined, {
    message: "Nothing to change.",
  });

export const JOURNAL_INVALID = `Give the entry a title (up to ${JOURNAL_TITLE_MAX} characters) and some content (up to ${JOURNAL_CONTENT_MAX.toLocaleString("en")}).`;
