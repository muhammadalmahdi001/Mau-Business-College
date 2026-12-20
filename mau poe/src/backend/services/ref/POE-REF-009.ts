import { defineService, ensure, forbidden } from "../../core/service";
export interface Cmt {
  id: string;
  reflectionVersionId: string;
  by: string;
  at: string;
  text: string;
  replyTo?: string;
}
/** Assessor comments on a reflection are append-only and attach to a specific reflection version; they never alter the learner's text. */
export default defineService<
  {
    comments: Cmt[];
    reflectionVersionId: string;
    reflectionLocked: boolean;
    text: string;
    replyTo?: string;
    id: string;
  },
  { comments: Cmt[] }
>(
  {
    code: "POE-REF-009",
    name: "Allow assessors to comment on reflections",
    roles: ["internal_assessor", "rpl_assessor", "trainer", "internal_verifier"],
  },
  ({ comments, reflectionVersionId, reflectionLocked, text, replyTo, id }, ctx) => {
    if (!reflectionLocked)
      throw forbidden("comment only on submitted (locked) reflection versions");
    ensure(text.trim().length >= 10, "comment too short");
    ensure(!comments.some((c) => c.id === id), "comment id already exists");
    if (replyTo)
      ensure(
        comments.some((c) => c.id === replyTo && c.reflectionVersionId === reflectionVersionId),
        "reply target not found on this version",
      );
    return {
      comments: [
        ...comments,
        {
          id,
          reflectionVersionId,
          by: ctx.actor.id,
          at: ctx.now().toISOString(),
          text: text.trim(),
          replyTo,
        },
      ],
    };
  },
);
