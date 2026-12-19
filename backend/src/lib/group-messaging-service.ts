// A35 COM009 — authorized group messaging: who may message which audience (a trainer only the learners of a course they teach; office roles any audience; learners nobody) with the audience rules shared with broadcasts. Small messages go out straight away; large ones are handed to bulk authorization (COM034). Every send is audited.
import { groupSendProblem } from "./a35-com-rules.js";
import { audienceProblem } from "./notification-audience-rules.js";
import { canTeachCourse } from "./course-access.js";
import { requestBulk } from "./bulk-authorization-service.js";
import { fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function mayMessage(actor: Actor, audience: { kind?: string; courseId?: string }) {
  const owns =
    audience.kind === "course" &&
    !!audience.courseId &&
    (await canTeachCourse(actor, audience.courseId));
  return groupSendProblem(actor.role, audience.kind ?? "users", owns);
}
export async function sendGroupMessage(
  actor: Actor,
  i: {
    audience: Record<string, unknown>;
    title: string;
    body: string;
    channels?: string[];
    priority?: "normal" | "urgent";
  },
) {
  const bad = audienceProblem(i.audience as never);
  if (bad) fail(400, bad);
  const denied = await mayMessage(actor, i.audience as { kind?: string; courseId?: string });
  if (denied) fail(403, denied);
  return requestBulk(
    {
      title: i.title,
      body: i.body,
      audience: i.audience,
      channels: i.channels?.length ? i.channels : ["in_app"],
      priority: i.priority ?? "normal",
    },
    actor,
  );
}
export const audiencesIMayUse = async (actor: Actor) => ({
  role: actor.role,
  kinds: (["users", "roles", "course"] as const).map((k) => ({
    kind: k,
    allowed:
      groupSendProblem(actor.role, k, k === "course") === null ||
      (["TRAINER", "PROGRAMME_COORDINATOR"].includes(actor.role) && k === "course"),
    note: groupSendProblem(actor.role, k, false),
  })),
});
