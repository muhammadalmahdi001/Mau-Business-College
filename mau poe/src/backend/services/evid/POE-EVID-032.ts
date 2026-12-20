import { defineService } from "../../core/service";
const METHODS: Record<string, string[]> = {
  observation: ["direct_observation", "video_recording"],
  demonstration: ["direct_observation", "video_recording", "simulation_log"],
  document: ["upload", "scan", "system_export"],
  photo: ["upload", "camera_capture"],
  video: ["upload", "camera_capture"],
  audio: ["upload", "recording"],
  questioning: ["oral_interview", "written_questions"],
  third_party_report: ["letter", "form", "interview"],
  simulation_output: ["system_export", "simulation_log"],
  work_sample: ["upload", "scan", "physical_inspection"],
};
export default defineService<
  { kind: string; method: string },
  { valid: boolean; allowed: string[]; reason?: string }
>(
  { code: "POE-EVID-032", name: "Record the collection method", roles: "any" },
  ({ kind, method }) => {
    const a = METHODS[kind];
    if (!a) return { valid: false, allowed: [], reason: `unknown evidence kind ${kind}` };
    return a.includes(method)
      ? { valid: true, allowed: a }
      : {
          valid: false,
          allowed: a,
          reason: `${method} is not a recognised collection method for ${kind}`,
        };
  },
);
