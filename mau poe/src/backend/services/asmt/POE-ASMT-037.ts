import { defineService, forbidden } from "../../core/service";
export default defineService<
  { tool: { id: string; version: number; status: string }; workflow: "controlled" | "formative" },
  { permitted: true; toolRef: string }
>(
  {
    code: "POE-ASMT-037",
    name: "Prevent unapproved tool versions from being used in controlled workflows",
    roles: "any",
    covers: ["POE-ASMT-038"],
  },
  ({ tool, workflow }) => {
    if (workflow === "controlled" && tool.status !== "approved")
      throw forbidden(
        `tool ${tool.id} v${tool.version} is ${tool.status}; only approved versions may be used`,
      );
    return { permitted: true, toolRef: `${tool.id}@v${tool.version}` };
  },
);
