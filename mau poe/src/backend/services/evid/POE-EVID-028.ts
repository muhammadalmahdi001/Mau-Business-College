import { defineService } from "../../core/service";
import { Problems, isoOk } from "../../core/validate";
export default defineService<
  {
    collectedOn: string;
    uploadedOn: string;
    window?: { from: string; to?: string; label: string };
    workplace?: { start: string; end: string };
  },
  { valid: boolean; problems: string[] }
>(
  { code: "POE-EVID-028", name: "Record the evidence collection date", roles: "any" },
  ({ collectedOn, uploadedOn, window, workplace }) => {
    const p = new Problems();
    if (!p.check(isoOk(collectedOn), "collection date invalid"))
      return { valid: false, problems: p.list };
    p.check(collectedOn <= uploadedOn, "collection date is after the upload date");
    if (window) {
      p.check(collectedOn >= window.from, `before ${window.label} start`);
      p.check(!window.to || collectedOn <= window.to, `after ${window.label} end`);
    }
    if (workplace)
      p.check(
        collectedOn >= workplace.start && collectedOn <= workplace.end,
        "workplace evidence dated outside the placement",
      );
    return { valid: p.ok, problems: p.list };
  },
);
