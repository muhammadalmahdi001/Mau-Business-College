// A30 INTG020 — run a submission through the external provider and store the result as a SimilarityCheck row,
// so it flows into the existing review -> integrity case path (A27).
import { prisma } from "./prisma.js";
import { comparableText } from "./similarity.js";
import { buildRequest, parseResponse, providerConfig } from "./plagiarism-provider-rules.js";

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export async function runExternalCheck(submissionId: string, actorId: string) {
  const cfg = providerConfig();
  if (!cfg.configured)
    fail(
      503,
      `No external plagiarism provider is configured: ${cfg.problems.join(" ")} The built-in word-overlap check is still available.`,
    );
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { questionResponses: { select: { questionId: true, answerGiven: true } } },
  });
  if (!submission) fail(404, "Submission not found.");
  if (!submission.assessmentId) fail(400, "Only assessment submissions can be checked here.");
  const text = comparableText(submission as any);
  if (!text) fail(400, "Submission has no text to check.");

  const { body, truncated } = buildRequest(text, submissionId);
  let res: Response;
  try {
    res = await fetch(process.env.PLAGIARISM_PROVIDER_URL!, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.PLAGIARISM_PROVIDER_KEY}`,
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    fail(502, "The plagiarism provider did not answer in time. Try again later.");
  }
  if (!res!.ok) fail(502, `The plagiarism provider refused the request (HTTP ${res!.status}).`);
  const parsed = parseResponse(await res!.json().catch(() => null));
  if (typeof parsed === "string") fail(502, parsed);

  const row = await prisma.similarityCheck.create({
    data: {
      assessmentId: submission.assessmentId,
      submissionId,
      pairedSubmissionId: null,
      similarityScore: parsed.score,
      overlappingSegments: JSON.stringify(parsed.sources),
      checkMethod: `external:${cfg.name}`,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "SIMILARITY_EXTERNAL_CHECK",
      entityType: "SimilarityCheck",
      entityId: row.id,
    },
  });
  return {
    id: row.id,
    score: parsed.score,
    sources: parsed.sources,
    provider: cfg.name,
    truncated,
  };
}
