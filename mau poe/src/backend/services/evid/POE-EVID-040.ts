import { defineService, conflict, ensure } from "../../core/service";
const FLOW: Record<string, string[]> = {
  draft: ["staged", "withdrawn"],
  staged: ["draft", "submitted", "withdrawn"],
  submitted: [],
  returned: ["staged"],
};
export default defineService<
  {
    status: "draft" | "staged" | "submitted" | "returned";
    to: "draft" | "staged" | "submitted";
    checks?: { hasMapping: boolean; hasDescription: boolean; validFile: boolean };
  },
  { status: string }
>(
  {
    code: "POE-EVID-040",
    name: "Support evidence drafts and staged submissions",
    roles: ["student", "trainer", "attachment_supervisor"],
  },
  ({ status, to, checks }) => {
    if (!(FLOW[status] ?? []).includes(to))
      throw conflict(`evidence cannot move ${status} -> ${to}`);
    if (to === "submitted") {
      ensure(!!checks, "submission checks required");
      ensure(
        checks.hasMapping && checks.hasDescription && checks.validFile,
        "mapping, description and a valid file are required to submit",
      );
    }
    return { status: to };
  },
);
