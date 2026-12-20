import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{
      id: string;
      label: string;
      critical: boolean;
      status: "ok" | "not_ok" | "na" | "unchecked";
    }>;
    incidentOccurred?: boolean;
  },
  {
    safeToProceed: boolean;
    stopReasons: string[];
    unchecked: string[];
    incidentReportRequired: boolean;
  }
>(
  {
    code: "POE-NITA-023",
    name: "Support safety checklist records",
    roles: ["internal_assessor", "trainer", "centre_manager", "attachment_supervisor"],
  },
  ({ items, incidentOccurred }) => {
    const stop = items
      .filter((i) => i.critical && i.status === "not_ok")
      .map((i) => `${i.id}: ${i.label}`);
    const un = items.filter((i) => i.status === "unchecked").map((i) => i.id);
    const critNA = items
      .filter((i) => i.critical && i.status === "na")
      .map((i) => `${i.id}: critical item cannot be N/A`);
    return {
      safeToProceed: !stop.length && !un.length && !critNA.length && !incidentOccurred,
      stopReasons: [
        ...stop,
        ...critNA,
        ...(incidentOccurred ? ["incident occurred: stop and report"] : []),
      ],
      unchecked: un,
      incidentReportRequired: !!incidentOccurred,
    };
  },
);
