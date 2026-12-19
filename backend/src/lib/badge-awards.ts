// A10 (STU048) — awarding badges that show up on a student's achievements page. /badges/award let any trainer award any
// badge to ANY student id in the college (not just their own learners), returned a 500 for an unknown student or badge, and
// told the student nothing. Coordinators and administrators keep college-wide reach; a trainer needs to teach the student.
export type AwardVerdict = { ok: true } | { ok: false; status: 403 | 404; message: string };

export const AWARD_ANY_STUDENT = new Set(["PROGRAMME_COORDINATOR", "SUPER_ADMIN"]);

export function awardVerdict(o: {
  role: string;
  teachesStudent: boolean;
  studentExists: boolean;
  badgeExists: boolean;
}): AwardVerdict {
  if (!o.studentExists) return { ok: false, status: 404, message: "Student not found." };
  if (!o.badgeExists) return { ok: false, status: 404, message: "Badge not found." };
  if (!AWARD_ANY_STUDENT.has(o.role) && !o.teachesStudent)
    return {
      ok: false,
      status: 403,
      message: "You can only award badges to students on your own courses.",
    };
  return { ok: true };
}

/** First award is a creation; awarding the same badge again changes nothing and must not notify twice. */
export const awardStatus = (alreadyHeld: boolean): 200 | 201 => (alreadyHeld ? 200 : 201);

// A14 (CER002) — badge administration. Before: a badge could be created with the same name as an existing one (the award
// picker then showed two identical badges), a one-character-name check was the only validation (an icon field of any length,
// descriptions of any size), creating and awarding left no audit entry, and an award could never be taken back.
export const BADGE_NAME_MAX = 60;
export const BADGE_DESCRIPTION_MAX = 300;
export const BADGE_ICON_MAX = 8;

export type BadgeInput = { name: string; description?: string | null; iconEmoji?: string | null };
export type BadgeCheck =
  | { ok: true; value: { name: string; description: string | null; iconEmoji: string } }
  | { ok: false; status: 400 | 409; message: string };

export function checkBadge(
  input: BadgeInput,
  existingNames: string[],
  ownName?: string,
): BadgeCheck {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > BADGE_NAME_MAX)
    return {
      ok: false,
      status: 400,
      message: `A badge name must be 2 to ${BADGE_NAME_MAX} characters.`,
    };
  const description = input.description?.trim() || null;
  if (description && description.length > BADGE_DESCRIPTION_MAX)
    return {
      ok: false,
      status: 400,
      message: `A description can be at most ${BADGE_DESCRIPTION_MAX} characters.`,
    };
  const iconEmoji = input.iconEmoji?.trim() || "🏅";
  if (iconEmoji.length > BADGE_ICON_MAX)
    return { ok: false, status: 400, message: "Use a single emoji for the badge icon." };
  const taken = existingNames.some(
    (n) => n.trim().toLowerCase() === name.toLowerCase() && n !== ownName,
  );
  if (taken) return { ok: false, status: 409, message: `A badge called "${name}" already exists.` };
  return { ok: true, value: { name, description, iconEmoji } };
}

/** Only coordinators and administrators take a badge back (a trainer may award, not revoke). */
export const canRevokeBadge = (role: string) => AWARD_ANY_STUDENT.has(role);
