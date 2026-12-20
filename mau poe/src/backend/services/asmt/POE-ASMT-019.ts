import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    tool: {
      id: string;
      version: number;
      status: "draft" | "approved" | "retired";
      contentSha256: string;
    };
    newContentSha256: string;
  },
  {
    next: { id: string; version: number; status: "draft"; contentSha256: string };
    changed: boolean;
  }
>(
  {
    code: "POE-ASMT-019",
    name: "Support assessment tool versioning",
    roles: ["trainer", "internal_assessor", "qa_officer", "programme_coordinator"],
  },
  ({ tool, newContentSha256 }) => {
    ensure(tool.status !== "retired", "retired tools cannot be versioned");
    const changed = tool.contentSha256 !== newContentSha256;
    return {
      changed,
      next: {
        id: tool.id,
        version: changed ? tool.version + 1 : tool.version,
        status: "draft",
        contentSha256: newContentSha256,
      },
    };
  },
);
