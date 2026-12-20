import { defineService } from "../../core/service";
import { Problems, isoOk } from "../../core/validate";
export default defineService<
  {
    scan: { pages: number; dpi: number; mime: string; legible: boolean };
    requiredSignatories: string[];
    attested: Array<{ role: string; signed: boolean; dateOnDocument?: string }>;
    documentDate?: string;
    scannedOn: string;
  },
  { valid: boolean; problems: string[]; missingSignatories: string[] }
>(
  {
    code: "POE-EVID-023",
    name: "Capture scanned signed documents",
    roles: ["student", "trainer", "registrar", "internal_assessor", "attachment_supervisor"],
  },
  ({ scan, requiredSignatories, attested, documentDate, scannedOn }) => {
    const p = new Problems();
    p.check(
      ["application/pdf", "image/png", "image/jpeg"].includes(scan.mime),
      "scan must be PDF/PNG/JPEG",
    );
    p.check(scan.pages >= 1, "no pages");
    p.check(scan.dpi >= 200, "scan resolution below 200 dpi");
    p.check(scan.legible, "document marked illegible");
    const signed = new Set(attested.filter((a) => a.signed).map((a) => a.role));
    const missing = requiredSignatories.filter((r) => !signed.has(r));
    p.check(!missing.length, `missing signatures: ${missing.join(", ")}`);
    if (documentDate) {
      p.check(
        isoOk(documentDate) && documentDate <= scannedOn,
        "document date is after the scan date",
      );
      for (const a of attested)
        if (a.signed && a.dateOnDocument)
          p.check(a.dateOnDocument >= documentDate, `${a.role}: signed before the document date`);
    }
    return { valid: p.ok, problems: p.list, missingSignatories: missing };
  },
);
