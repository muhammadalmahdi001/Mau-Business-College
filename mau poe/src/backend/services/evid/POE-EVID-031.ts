import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    source: "learner" | "trainer" | "assessor" | "supervisor" | "third_party" | "vbl" | "system";
    creator: { id?: string; name?: string; contact?: string };
    vblActivityId?: string;
    uploadedBy: string;
  },
  {
    valid: boolean;
    problems: string[];
    provenance: {
      source: string;
      creatorLabel: string;
      uploadedBy: string;
      assertedByUploader: boolean;
    };
  }
>(
  { code: "POE-EVID-031", name: "Record the evidence creator and source", roles: "any" },
  ({ source, creator, vblActivityId, uploadedBy }) => {
    const p = new Problems();
    const label = creator.id ?? creator.name ?? "";
    p.check(!!label.trim(), "creator required");
    if (source === "third_party")
      p.check(!!creator.name && !!creator.contact, "third-party source needs name and contact");
    if (source === "vbl") p.check(!!vblActivityId, "VBL source needs the activity identifier");
    if (source === "system")
      p.check(
        uploadedBy === "system",
        "system-sourced evidence can only be uploaded by the system",
      );
    return {
      valid: p.ok,
      problems: p.list,
      provenance: {
        source,
        creatorLabel: label,
        uploadedBy,
        assertedByUploader: !!creator.id && creator.id !== uploadedBy ? false : true,
      },
    };
  },
);
