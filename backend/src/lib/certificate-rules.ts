// A14 (CER008/009/010/011/017) — certificate issuance, history, verification and revocation rules (pure).
// Gaps closed: a registrar could issue any number of live certificates for one student (each with its own valid-looking
// id); issuance left no audit entry (transcripts did); the signed payload was never stored, so a certificate could not be
// re-checked and the public verification page said "valid" without checking the signature; revoking an unknown id
// crashed (500) and revoking twice overwrote the original reason and date.
export type Problem = { status: number; message: string };

export function certificateIssueProblem(
  student: { academicStatus: string },
  liveCertificates: { documentId: string }[],
): Problem | null {
  if (student.academicStatus !== "GRADUATED")
    return { status: 400, message: "Student has not been marked as graduated yet." };
  if (liveCertificates.length > 0) {
    return {
      status: 409,
      message: `This student already holds certificate ${liveCertificates[0].documentId}. Revoke it first if it has to be reissued.`,
    };
  }
  return null;
}

/** true = the stored payload still matches its signature, false = it does not, null = nothing stored to check (older records). */
export function authenticity(
  payloadText: string | null | undefined,
  signedHash: string,
  verify: (payload: Record<string, unknown>, signature: string) => boolean,
): boolean | null {
  if (!payloadText) return null;
  try {
    const p = JSON.parse(payloadText) as unknown;
    if (!p || typeof p !== "object" || Array.isArray(p)) return false;
    return verify(p as Record<string, unknown>, signedHash);
  } catch {
    return false;
  }
}

export function revokeProblem(
  record: { revoked: boolean; revokedAt?: Date | null } | null,
): Problem | null {
  if (!record) return { status: 404, message: "No document found with that ID." };
  if (record.revoked)
    return {
      status: 409,
      message: `This document was already revoked${record.revokedAt ? ` on ${record.revokedAt.toISOString().slice(0, 10)}` : ""}.`,
    };
  return null;
}

export type HistoryRow<T> = T & { version: number; current: boolean };
/** Oldest first, numbered, with the latest live (not revoked) one marked current. */
export function withVersions<T extends { issuedAt: Date; revoked: boolean }>(
  rows: T[],
): HistoryRow<T>[] {
  const sorted = [...rows].sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime());
  let currentIdx = -1;
  sorted.forEach((r, i) => {
    if (!r.revoked) currentIdx = i;
  });
  return sorted.map((r, i) => ({ ...r, version: i + 1, current: i === currentIdx }));
}
