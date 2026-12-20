import { createHash } from "node:crypto";
import { PoeError } from "../core/service";
import type { PoeApp } from "../runtime/app";

/**
 * Turns any failure into the three-part message the content standard asks for: what happened, why, what to do next.
 * The technical detail never reaches the screen. It is written to the audit chain under a short support reference
 * (the person can copy it), so a support officer can still find the real cause.
 */
export interface PlainError {
  title: string;
  why: string;
  next: string;
  reference: string;
  code: string;
}

const FRIENDLY: Array<{ test: RegExp; title: string; why: string; next: string; code: string }> = [
  {
    test: /not ready to submit|not ready/i,
    code: "not_ready",
    title: "We couldn't submit yet.",
    why: "Some things are still missing from your portfolio.",
    next: "Open the checklist to see what to finish.",
  },
  {
    test: /declaration/i,
    code: "declaration",
    title: "We couldn't record your declaration.",
    why: "It can only be signed by you, and only while your portfolio is open.",
    next: "Check the box to confirm the work is your own, then try again.",
  },
  {
    test: /resolution|too low/i,
    code: "photo_small",
    title: "This photo is too small to show the detail.",
    why: "Photos must be at least 640 × 480 so your assessor can see the work.",
    next: "Take it again closer to the work.",
  },
  {
    test: /already acknowledged/i,
    code: "already_done",
    title: "You have already replied to this feedback.",
    why: "Each piece of feedback can be answered once.",
    next: "Nothing more to do here.",
  },
  {
    test: /resubmission limit/i,
    code: "limit",
    title: "You can't resend this evidence again.",
    why: "It has reached the number of times it can be resent.",
    next: "Ask your trainer to help you add a new piece of evidence.",
  },
  {
    test: /under active review/i,
    code: "in_review",
    title: "You can't withdraw this yet.",
    why: "Your assessor is looking at it now.",
    next: "Ask your assessor to return it if it needs to change.",
  },
  {
    test: /quota|storage/i,
    code: "storage",
    title: "You've used all your storage.",
    why: "There is no room left for new files.",
    next: "Remove files you no longer need or ask your coordinator for more space.",
  },
];

export function plainError(
  app: PoeApp | null,
  e: unknown,
  context: string,
  staff = false,
): { status: number; error: PlainError } {
  const pe = e instanceof PoeError ? e : null;
  const status = pe?.status ?? 500;
  const raw = pe?.message ?? (e instanceof Error ? e.message : "unexpected");
  const reference =
    "REF-" +
    createHash("sha256")
      .update(`${Date.now()}:${context}:${raw}:${Math.random()}`)
      .digest("hex")
      .slice(0, 8)
      .toUpperCase();
  let out: Omit<PlainError, "reference">;
  const hit = staff ? undefined : FRIENDLY.find((f) => f.test.test(raw));
  /* Staff actions fail with sentences written for staff ("only the assigned assessor can do this"), so they are shown as they are. */
  if (staff && pe && [400, 403, 404, 409, 422].includes(status) && raw.length <= 240)
    out = {
      code: `staff_${status}`,
      title:
        status === 403
          ? "You can't do that."
          : status === 404
            ? "We can't find that."
            : status === 409
              ? "This changed, or is not in the right state."
              : "We couldn't save that.",
      why: raw.charAt(0).toUpperCase() + raw.slice(1) + (/[.!?]$/.test(raw) ? "" : "."),
      next:
        status === 409
          ? "Reload the page to see the latest, then try again."
          : "Check what you entered and try again.",
    };
  else if (hit) out = hit;
  else if (status === 401)
    out = {
      code: "signed_out",
      title: "You are signed out.",
      why: "Your session ended or was never started.",
      next: "Sign in again to carry on.",
    };
  else if (status === 403)
    out = {
      code: "no_access",
      title: "You don't have access to this.",
      why: "Your role does not include this page or action.",
      next: "If you think you should, ask your coordinator.",
    };
  else if (status === 404)
    out = {
      code: "not_found",
      title: "We can't find that.",
      why: "It may have been moved or you may not have access to it.",
      next: "Go back and choose it again from the list.",
    };
  else if (status === 409)
    out = {
      code: "changed",
      title: "This changed while you were working.",
      why: "Someone or something updated it before your change was saved.",
      next: "Reload the page to see the latest version, then try again.",
    };
  else if (status === 413)
    out = {
      code: "too_big",
      title: "That file is too large.",
      why: "The file is bigger than the limit for one upload.",
      next: "Choose a smaller file or record a shorter video.",
    };
  else if (status === 422 || status === 400)
    out = {
      code: "check_input",
      title: "We couldn't save that.",
      why: "Something in what you entered needs another look.",
      next: "Check the highlighted fields and try again.",
    };
  else if (status === 429)
    out = {
      code: "slow_down",
      title: "Too many requests in a short time.",
      why: "We pause people briefly to keep the system fast for everyone.",
      next: "Wait a few seconds, then try again.",
    };
  else
    out = {
      code: "unexpected",
      title: "Something went wrong on our side.",
      why: "Your work is safe and nothing was lost.",
      next: "Try again in a moment. If it keeps happening, send us the reference below.",
    };
  try {
    app?.rt.audit({
      actor: "system:bff",
      action: "bff.error",
      entity: "http",
      entityId: context,
      data: { reference, status, message: raw.slice(0, 300) },
    });
  } catch {
    /* auditing must never hide the original problem */
  }
  return { status: status >= 400 && status < 600 ? status : 500, error: { ...out, reference } };
}
