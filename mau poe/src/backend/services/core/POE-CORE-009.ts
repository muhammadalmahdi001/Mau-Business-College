import { defineService, ensure } from "../../core/service";
type Sec = { key: string; mandatory: boolean };
export interface In {
  current: { version: string; status: "draft" | "published"; sections: Sec[] };
  proposed: Sec[];
}
export interface Out {
  newVersion: string;
  bump: "major" | "minor" | "patch" | "none";
  createsNewDraft: boolean;
  added: string[];
  removed: string[];
  mandatoryChanged: string[];
}
/** Published templates are immutable: any change yields a new draft version with a semver bump derived from the diff. */
export default defineService<In, Out>(
  {
    code: "POE-CORE-009",
    name: "Support controlled portfolio template versioning",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ current, proposed }) => {
    ensure(/^\d+\.\d+\.\d+$/.test(current.version), "version must be semver");
    const cm = new Map(current.sections.map((s) => [s.key, s.mandatory]));
    const pm = new Map(proposed.map((s) => [s.key, s.mandatory]));
    const added = [...pm.keys()].filter((k) => !cm.has(k));
    const removed = [...cm.keys()].filter((k) => !pm.has(k));
    const mandatoryChanged = [...pm.keys()].filter((k) => cm.has(k) && cm.get(k) !== pm.get(k));
    const major =
      removed.some((k) => cm.get(k)) || added.some((k) => pm.get(k)) || mandatoryChanged.length > 0;
    const bump = major ? "major" : added.length || removed.length ? "minor" : "none";
    const [a, b, c] = current.version.split(".").map(Number);
    const nv =
      bump === "major" ? `${a + 1}.0.0` : bump === "minor" ? `${a}.${b + 1}.0` : current.version;
    return {
      newVersion: nv,
      bump,
      createsNewDraft: current.status === "published" && bump !== "none",
      added,
      removed,
      mandatoryChanged,
    };
  },
);
