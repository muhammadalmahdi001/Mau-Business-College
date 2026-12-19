// A35 SEC036 — backup restoration testing: a restore drill is planned (what backup, target time), performed, and recorded with how long it took, whether the restored data matched its checksum, and what was found. A failed checksum is a fail whatever the time; a slow restore is partial; anything not a pass needs written findings and brings the next drill forward to 30 days. A backup that has not been restored successfully in 90 days is reported as overdue.
import { dueReport, planTest, recordResult, testHistory } from "./resilience-test-core.js";

type Actor = { id: string; role: string };
export const planRestoreTest = (
  actor: Actor,
  i: { scope: string; scheduledFor: Date; targetMinutes: number },
) => planTest("restore", actor, i);
export const recordRestoreResult = (
  actor: Actor,
  id: string,
  r: { actualMinutes: number; checksumVerified: boolean; findings?: string | null },
) => recordResult("restore", actor, id, r);
export const restoreTestHistory = (actor: Actor) => testHistory("restore", actor);
export const restoreTestsDue = (actor: Actor) => dueReport("restore", actor);
