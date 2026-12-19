// A35 SEC037 — disaster recovery testing: an exercise is planned with a recovery-time target (RTO) and a data-loss limit (RPO), performed, and recorded with the time taken and data lost. Over target is partial, more than twice the target is a fail; anything not a pass needs findings and a repeat within 30 days. No passing exercise in 180 days shows as overdue.
import { dueReport, planTest, recordResult, testHistory } from "./resilience-test-core.js";

type Actor = { id: string; role: string };
export const planDrExercise = (
  actor: Actor,
  i: { scope: string; scheduledFor: Date; targetMinutes: number; dataLossMinutesTarget: number },
) => planTest("disaster_recovery", actor, i);
export const recordDrResult = (
  actor: Actor,
  id: string,
  r: { actualMinutes: number; dataLossMinutesActual: number; findings?: string | null },
) => recordResult("disaster_recovery", actor, id, r);
export const drExerciseHistory = (actor: Actor) => testHistory("disaster_recovery", actor);
export const drExercisesDue = (actor: Actor) => dueReport("disaster_recovery", actor);
