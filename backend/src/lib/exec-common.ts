// B3 executive desks — shared guard and helpers. Only the Principal, Deputy Principal and system administrator use these desks.
import { fail, type Actor } from "./gov-common.js";
export { audit, nameOf, notify, people, type Actor } from "./gov-common.js";
export { fail };

export const EXEC_ROLES = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const isExec = (role: string) => (EXEC_ROLES as readonly string[]).includes(role);
export function assertBudgetAccess(actor: Actor): void {
  if (!isExec(actor.role) && !["FINANCE_OFFICER", "ACCOUNTANT"].includes(actor.role)) {
    fail(403, "This desk is for Finance, the Principal and the Deputy Principal.");
  }
}
export function assertExec(actor: Actor): void {
  if (!isExec(actor.role)) fail(403, "This desk is for the Principal and Deputy Principal.");
}
export { monthKey, pct, lastMonths } from "./exec-math.js";
import { monthKey as _mk } from "./exec-math.js";
void _mk;
