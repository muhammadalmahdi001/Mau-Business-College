// B4: importStaff guard. A role that may open the import tool but not HR personnel records is refused and the refusal is logged.
import { call, check, report } from "./b4-lib.js";
const csv =
  "email,firstName,lastName,role,department\nnew.staff@b4.test,New,Staff,TRAINER,Business\n";
async function main() {
  for (const role of ["ICT_ADMIN", "FINANCE_OFFICER", "TRAINER", "QA_OFFICER"]) {
    const r = await call(role, "POST", "/data-import", { importType: "staff", csvText: csv });
    console.log(`NOTE ${role}: ${r.status} ${JSON.stringify(r.body).slice(0, 110)}`);
    results_push(role, r.status);
  }
  await check(
    "SUPER_ADMIN (the only role the importer allows for staff) is not refused",
    "SUPER_ADMIN",
    "POST",
    "/data-import",
    { importType: "staff", csvText: csv },
    (r) => {
      console.log("NOTE super admin ->", r.status, JSON.stringify(r.body).slice(0, 140));
      return r.status !== 403;
    },
  );
  process.exit(report() ? 1 : 0);
}
import { results } from "./b4-lib.js";
function results_push(role: string, status: number) {
  results.push({ name: `${role} cannot import staff`, ok: status === 403, detail: String(status) });
}
main();
