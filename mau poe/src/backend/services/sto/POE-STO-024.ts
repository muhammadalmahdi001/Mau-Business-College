import { defineService } from "../../core/service";
export default defineService<
  {
    package: {
      id: string;
      files: Array<{ path: string; confidential?: boolean; forLearnerOnly?: boolean }>;
      accessList: Array<{ actorId: string; role: string; expiresAt?: string }>;
      encrypted: boolean;
      includesAccessManifest: boolean;
    };
    destination: "learner" | "assessor" | "external_verifier" | "regulator_manual";
  },
  { acceptable: boolean; problems: string[]; filesToStrip: string[] }
>(
  {
    code: "POE-STO-024",
    name: "Ensure backups and exports preserve access restrictions",
    roles: ["system_admin", "qa_officer", "registrar"],
  },
  ({ package: p, destination }) => {
    const prob: string[] = [];
    if (!p.encrypted) prob.push("package must be encrypted at rest");
    if (!p.includesAccessManifest) prob.push("package must carry its access manifest");
    if (p.accessList.some((a) => !a.expiresAt)) prob.push("every access entry needs an expiry");
    const strip = p.files
      .filter(
        (f) =>
          (f.confidential && destination !== "assessor") ||
          (f.forLearnerOnly && destination !== "learner"),
      )
      .map((f) => f.path);
    return { acceptable: !prob.length, problems: prob, filesToStrip: strip };
  },
);
