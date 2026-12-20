import { defineService, conflict } from "../../core/service";
export default defineService<
  {
    current: { assemblyVersion: number; contentSha256: string; lockedBySubmission: boolean };
    newContentSha256: string;
  },
  { assemblyVersion: number; changed: boolean; action: "keep" | "increment" }
>(
  {
    code: "POE-FOL-021",
    name: "Record portfolio assembly version",
    roles: "any",
    covers: ["POE-FOL-022"],
  },
  ({ current, newContentSha256 }) => {
    if (current.contentSha256 === newContentSha256)
      return { assemblyVersion: current.assemblyVersion, changed: false, action: "keep" };
    if (current.lockedBySubmission)
      throw conflict(
        "assembly is frozen by a submitted snapshot; re-open via the return/resubmission workflow",
      );
    return { assemblyVersion: current.assemblyVersion + 1, changed: true, action: "increment" };
  },
);
