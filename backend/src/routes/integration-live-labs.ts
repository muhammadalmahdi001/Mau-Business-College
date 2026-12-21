// Live Class -> Virtual Labs. Mounted at /api/sync/live/labs (inside sync-contract.ts).
//   POST /launch  { externalId }   header X-Portal-Key
// The Live Class asks for a one-time sign-in link to the Virtual Labs for the person in the room. It is the same
// short-lived, signed assertion the portal itself hands out (POST /integration/v1/sso/assertion), so the labs
// accept it exactly as they accept a portal launch and no second password is involved.
import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { issueSsoAssertion } from "../integration/signing.js";
import { safeEqual } from "../lib/live-class-contract.js";

export const integrationLiveLabsRouter = Router();

integrationLiveLabsRouter.post("/launch", async (req, res) => {
  const key = (process.env.LIVE_CLASS_PORTAL_KEY ?? "").trim();
  const secret = process.env.PORTAL_SSO_SECRET;
  const labUrl = (process.env.VBL_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  if (key.length < 24 || !secret || !labUrl)
    return res.status(503).json({ message: "Virtual Labs launch is not configured on this server." });
  if (!safeEqual(req.header("x-portal-key") ?? "", key)) return res.status(401).json({ error: "bad_key" });

  const ident = typeof req.body?.externalId === "string" ? req.body.externalId.trim() : "";
  if (!ident || ident.length > 120) return res.status(400).json({ error: "invalid_request" });

  const student = await prisma.student.findFirst({
    where: { OR: [{ studentNumber: ident }, { admissionNumber: ident }] },
    select: { id: true, studentNumber: true, userId: true },
  });
  const trainer = student
    ? null
    : await prisma.trainer.findFirst({
        where: { OR: [{ staffNumber: ident }, ...(ident.startsWith("TR-") ? [{ id: ident.slice(3) }] : [])] },
        select: { id: true, userId: true },
      });
  const userId = student?.userId ?? trainer?.userId;
  const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
  if (!user || !user.isActive)
    return res.status(403).json({ message: "Only active students and trainers can open the Virtual Labs." });

  const { assertion, expiresAt } = issueSsoAssertion(secret, {
    sub: user.id,
    portalUserId: user.id,
    portalStudentId: student?.id,
    portalTrainerId: trainer?.id,
    registrationNumber: student?.studentNumber,
    roles: [user.role],
  });
  await prisma.auditLog.create({
    data: { userId: user.id, action: "LIVE_CLASS_LAB_LAUNCH", entityType: "User", entityId: user.id, metadata: { via: "live-class" } },
  });
  // the assertion rides in the URL fragment so it is never sent to a server or logged
  res.json({ url: `${labUrl}/platform/#assertion=${encodeURIComponent(assertion)}`, expiresAt });
});
