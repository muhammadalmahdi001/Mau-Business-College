// B2 APP-004 — which documents an application needs and where each one stands. Pure.
export type DocLite = {
  id: string;
  category: string;
  uploadedAt: Date;
  verified: boolean;
  originalName?: string | null;
};
export type ReviewLite = {
  documentId: string;
  status: string;
  reason?: string | null;
  createdAt: Date;
};
export type RequiredDoc = { category: string; label: string; hint: string };

/**
 * Assumption (documented for the registrar): every applicant needs an ID document and an academic certificate;
 * an applicant who claims prior learning also needs supporting evidence. Change this table to change the policy.
 */
export function requiredDocuments(input: { priorLearningClaim: boolean }): RequiredDoc[] {
  const base: RequiredDoc[] = [
    {
      category: "id_document",
      label: "National ID or birth certificate",
      hint: "A clear photo or scan of both sides.",
    },
    {
      category: "certificate",
      label: "KCSE or highest academic certificate",
      hint: "Result slip or certificate showing your grades.",
    },
  ];
  if (input.priorLearningClaim)
    base.push({
      category: "evidence",
      label: "Evidence of prior learning",
      hint: "Certificates, work letters or a portfolio extract.",
    });
  return base;
}

export type DocStatus = "missing" | "received" | "accepted" | "needs_replacement";
export type DocRow = {
  category: string;
  label: string;
  hint: string;
  status: DocStatus;
  documentId: string | null;
  fileName: string | null;
  uploadedAt: Date | null;
  reason: string | null;
};

export function documentStatus(
  required: RequiredDoc[],
  docs: DocLite[],
  reviews: ReviewLite[],
): DocRow[] {
  return required.map((r) => {
    const mine = docs
      .filter((d) => d.category === r.category)
      .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
    const latest = mine[0];
    if (!latest)
      return {
        ...r,
        status: "missing",
        documentId: null,
        fileName: null,
        uploadedAt: null,
        reason: null,
      };
    const review = reviews
      .filter((x) => x.documentId === latest.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    let status: DocStatus = "received";
    if (review?.status === "needs_replacement") status = "needs_replacement";
    else if (review?.status === "accepted" || latest.verified) status = "accepted";
    return {
      ...r,
      status,
      documentId: latest.id,
      fileName: latest.originalName ?? null,
      uploadedAt: latest.uploadedAt,
      reason: review?.status === "needs_replacement" ? (review.reason ?? null) : null,
    };
  });
}

export const countByStatus = (rows: DocRow[]) => ({
  missing: rows.filter((r) => r.status === "missing").length,
  received: rows.filter((r) => r.status === "received").length,
  accepted: rows.filter((r) => r.status === "accepted").length,
  needsReplacement: rows.filter((r) => r.status === "needs_replacement").length,
});

export function reviewProblem(status: string, reason: string | undefined): string | null {
  if (status !== "accepted" && status !== "needs_replacement")
    return "Choose accepted or needs replacement.";
  if (status === "needs_replacement" && (reason ?? "").trim().length < 5)
    return "Tell the applicant what is wrong with the document.";
  return null;
}
