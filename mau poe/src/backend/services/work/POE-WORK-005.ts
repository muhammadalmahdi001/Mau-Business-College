import { defineService } from "../../core/service";
export default defineService<
  {
    authorisation: {
      supervisorId: string;
      placementId: string;
      authorisedBy: string;
      authorisedOn: string;
      validFrom: string;
      validTo?: string;
      scope: string[];
      revokedOn?: string;
    };
    action: { onDate: string; scopeNeeded: string; placementId: string };
  },
  { permitted: boolean; reasons: string[] }
>(
  { code: "POE-WORK-005", name: "Record workplace supervisor authorisation", roles: "any" },
  ({ authorisation: a, action }) => {
    const r: string[] = [];
    if (a.placementId !== action.placementId) r.push("authorisation is for a different placement");
    if (action.onDate < a.validFrom || (a.validTo && action.onDate > a.validTo))
      r.push("authorisation not valid on that date");
    if (a.revokedOn && a.revokedOn <= action.onDate) r.push("authorisation revoked");
    if (!a.scope.includes(action.scopeNeeded))
      r.push(`authorisation does not cover '${action.scopeNeeded}'`);
    if (a.authorisedOn > a.validFrom) r.push("authorisation was recorded after it took effect");
    return { permitted: !r.length, reasons: r };
  },
);
