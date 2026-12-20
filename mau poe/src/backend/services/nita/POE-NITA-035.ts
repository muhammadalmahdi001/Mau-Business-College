import { defineService } from "../../core/service";
export interface Equipment {
  id: string;
  type: string;
  condition: "good" | "fair" | "poor" | "out_of_service";
  calibrationDue?: string;
  photoEvidenceId?: string;
}
/** Testing-centre equipment evidence: for each required equipment type, enough working items, calibrated on the test date, each backed by evidence (a photo or record). */
export default defineService<
  {
    required: Array<{ type: string; qty: number; needsCalibration?: boolean }>;
    inventory: Equipment[];
    testDate: string;
  },
  {
    ok: boolean;
    byType: Array<{
      type: string;
      need: number;
      usable: number;
      shortBy: number;
      issues: string[];
    }>;
    unevidenced: string[];
  }
>(
  {
    code: "POE-NITA-035",
    name: "Support testing-centre equipment and facility evidence",
    roles: ["centre_manager", "qa_officer", "programme_coordinator"],
  },
  ({ required, inventory, testDate }) => {
    const unev: string[] = [];
    const byType = required.map((r) => {
      const items = inventory.filter((i) => i.type === r.type);
      const issues: string[] = [];
      let usable = 0;
      for (const i of items) {
        if (i.condition === "out_of_service" || i.condition === "poor") {
          issues.push(`${i.id}: ${i.condition.replace("_", " ")}`);
          continue;
        }
        if (r.needsCalibration && (!i.calibrationDue || i.calibrationDue < testDate)) {
          issues.push(
            `${i.id}: calibration ${i.calibrationDue ? `lapsed ${i.calibrationDue}` : "not recorded"}`,
          );
          continue;
        }
        if (!i.photoEvidenceId) {
          unev.push(i.id);
          issues.push(`${i.id}: no evidence attached`);
          continue;
        }
        usable++;
      }
      return { type: r.type, need: r.qty, usable, shortBy: Math.max(0, r.qty - usable), issues };
    });
    return { ok: byType.every((b) => b.shortBy === 0), byType, unevidenced: unev };
  },
);
