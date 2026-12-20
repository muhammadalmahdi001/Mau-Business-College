import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    request: "issue_certificate" | "mark_qualified" | "print_certificate";
    portfolioComplete: boolean;
    officialAwardRef?: string;
  },
  { allowed: true }
>(
  {
    code: "POE-DEC-020",
    name: "Never issue an official qualification or certification solely because a portfolio is marked complete",
    roles: "any",
  },
  ({ request, officialAwardRef }) => {
    if (!officialAwardRef?.trim())
      throw forbidden(
        `${request} refused: portfolio completeness is not an award. An official award reference from the awarding body is required.`,
      );
    return { allowed: true };
  },
);
