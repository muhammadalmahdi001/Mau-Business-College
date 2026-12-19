// B2 WFL-003 — delegation of approvals. Pure.
export type DelegationLite = {
  fromUserId: string;
  toUserId: string;
  definitionId?: string | null;
  startsAt: Date;
  endsAt: Date;
  revokedAt?: Date | null;
};
export const MAX_DELEGATION_DAYS = 90;

export function isActiveDelegation(d: DelegationLite, now: Date): boolean {
  return (
    !d.revokedAt && d.startsAt.getTime() <= now.getTime() && now.getTime() <= d.endsAt.getTime()
  );
}

export function delegationAppliesTo(d: DelegationLite, definitionId: string): boolean {
  return !d.definitionId || d.definitionId === definitionId;
}

export function validateDelegation(input: {
  fromUserId: string;
  toUserId: string;
  startsAt: Date;
  endsAt: Date;
  now: Date;
  toHasDelegatedAway: boolean;
  fromIsActingDelegate: boolean;
}): string | null {
  if (input.fromUserId === input.toUserId) return "You cannot delegate to yourself.";
  if (input.endsAt.getTime() <= input.startsAt.getTime()) return "The end must be after the start.";
  if (input.endsAt.getTime() <= input.now.getTime())
    return "The delegation has already ended. Choose a future end date.";
  const days = (input.endsAt.getTime() - input.startsAt.getTime()) / 86_400_000;
  if (days > MAX_DELEGATION_DAYS)
    return `A delegation can last at most ${MAX_DELEGATION_DAYS} days.`;
  if (input.toHasDelegatedAway)
    return "That person has delegated their own approvals to someone else, so they cannot receive yours.";
  if (input.fromIsActingDelegate)
    return "You are acting as someone's delegate right now and cannot pass those approvals on.";
  return null;
}
