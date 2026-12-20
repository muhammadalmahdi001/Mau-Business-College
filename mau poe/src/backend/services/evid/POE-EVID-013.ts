import { defineService } from "../../core/service";
import { Problems, words, isoOk } from "../../core/validate";
const REL = [
  "employer",
  "supervisor",
  "customer",
  "colleague",
  "community_member",
  "other_professional",
];
export default defineService<
  {
    author: {
      name: string;
      relationship: string;
      contact: string;
      contactVerified: boolean;
      isFamilyMember?: boolean;
    };
    statement: string;
    writtenOn: string;
    declarationOfTruth: boolean;
    tasksDescribed: string[];
  },
  { valid: boolean; problems: string[]; weight: "corroborating" }
>(
  {
    code: "POE-EVID-013",
    name: "Capture third-party evidence and testimonials",
    roles: ["student", "trainer", "internal_assessor", "attachment_supervisor"],
  },
  ({ author: a, statement, writtenOn, declarationOfTruth, tasksDescribed }) => {
    const p = new Problems();
    p.check(a.name.trim().length > 3, "author name required");
    p.check(REL.includes(a.relationship), "relationship not in the permitted list");
    p.check(!a.isFamilyMember, "testimonials from family members are not accepted");
    p.check(
      /\S+@\S+\.\S+|\+?\d[\d\s-]{7,}/.test(a.contact),
      "valid contact (email/phone) required",
    );
    p.check(a.contactVerified, "author contact must be verified by staff");
    p.check(words(statement) >= 40, "statement needs at least 40 words");
    p.check(isoOk(writtenOn), "date invalid");
    p.check(declarationOfTruth, "declaration of truth required");
    p.check(tasksDescribed.length > 0, "describe the tasks the learner performed");
    return { valid: p.ok, problems: p.list, weight: "corroborating" as const };
  },
);
