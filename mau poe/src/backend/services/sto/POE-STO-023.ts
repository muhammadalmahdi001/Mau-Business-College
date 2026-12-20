import { defineService } from "../../core/service";
export default defineService<
  { dbKeys: string[]; storeKeys: string[]; graceKeys?: string[] },
  { orphanFiles: string[]; danglingRecords: string[] }
>(
  {
    code: "POE-STO-023",
    name: "Prevent orphaned files during record deletion or rollback",
    roles: ["system_admin", "qa_officer"],
    covers: ["POE-STO-020"],
  },
  ({ dbKeys, storeKeys, graceKeys = [] }) => {
    const d = new Set(dbKeys);
    const s = new Set(storeKeys);
    const g = new Set(graceKeys);
    return {
      orphanFiles: storeKeys.filter((k) => !d.has(k) && !g.has(k)).sort(),
      danglingRecords: dbKeys.filter((k) => !s.has(k)).sort(),
    };
  },
);
