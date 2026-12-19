// A39 BKP001 — automated database backups. Defines the schedule for database backup jobs; the backup runner polls dueNow() (or the ops tab) and reports each run through backup-integration-service, which stamps the job's last run. This service never dumps the database itself: the hosting platform does, and we track that it happened on time.
import { defineJob, dueJobs, listJobs, setEnabled, type JobInput } from "./backup-job-kit.js";
const KIND = "db";
export const define = (actor: { id: string; role: string }, j: JobInput) =>
  defineJob(KIND, actor, j);
export const setActive = (actor: { id: string; role: string }, id: string, enabled: boolean) =>
  setEnabled(KIND, actor, id, enabled);
export const list = (actor: { role: string }, now = new Date()) => listJobs(KIND, actor, now);
export const dueNow = async (now = new Date()) =>
  (await dueJobs(KIND, now)).map((j) => ({ id: j.id, name: j.name, target: j.target }));
