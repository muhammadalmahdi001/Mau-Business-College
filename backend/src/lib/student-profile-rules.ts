// A15 (SEC011, SEC050) — what a student may change on their own profile, and what the API may send back.
// PATCH /me/profile accepted unbounded strings, any `data:image/*` URL (including SVG) and answered with the whole
// Student row. Now: bounded text, a phone shape check, a raster-image allow-list for the photo, and a minimal reply.
export const PROFILE_PHOTO_MAX_CHARS = 300_000;
const PHOTO = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+=*$/;
const PHONE = /^\+?[0-9][0-9 ()-]{6,18}$/;

export type ProfilePatch = {
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  photoDataUrl?: string;
};

export function parseProfilePatch(
  body: unknown,
): { ok: true; data: ProfilePatch } | { ok: false; message: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const data: ProfilePatch = {};
  if (b.emergencyContactName !== undefined) {
    if (typeof b.emergencyContactName !== "string")
      return { ok: false, message: "Emergency contact name must be text." };
    const v = b.emergencyContactName.replace(/\s+/g, " ").trim();
    if (v.length > 120)
      return { ok: false, message: "Emergency contact name must be at most 120 characters." };
    data.emergencyContactName = v;
  }
  if (b.emergencyContactPhone !== undefined) {
    if (typeof b.emergencyContactPhone !== "string")
      return { ok: false, message: "Emergency contact phone must be text." };
    const v = b.emergencyContactPhone.trim();
    if (v !== "" && !PHONE.test(v))
      return {
        ok: false,
        message: "Emergency contact phone is not valid. Use digits, spaces, + ( ) or -.",
      };
    data.emergencyContactPhone = v;
  }
  if (b.photoDataUrl !== undefined) {
    if (typeof b.photoDataUrl !== "string")
      return { ok: false, message: "Photo must be an image." };
    if (b.photoDataUrl.length > PROFILE_PHOTO_MAX_CHARS)
      return { ok: false, message: "Photo is too large — try a smaller image." };
    if (!PHOTO.test(b.photoDataUrl))
      return { ok: false, message: "Photo must be a PNG, JPEG or WebP image." };
    data.photoDataUrl = b.photoDataUrl;
  }
  if (Object.keys(data).length === 0) return { ok: false, message: "Nothing to update." };
  return { ok: true, data };
}

/** The reply to a profile update: what changed is confirmed, nothing else about the student is echoed. */
export function profileReply(s: {
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  photoDataUrl?: string | null;
}) {
  return {
    emergencyContactName: s.emergencyContactName ?? null,
    emergencyContactPhone: s.emergencyContactPhone ?? null,
    hasPhoto: Boolean(s.photoDataUrl),
  };
}
