import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    text: string;
    approvals?: { testingCentreApprovalRef?: string; certificationAuthorisationRef?: string };
  },
  { allowed: true }
>(
  {
    code: "POE-NITA-040",
    name: "Never represent MAU Business College as a NITA-approved testing centre or imply that LMS results constitute official NITA certification without authorisation",
    roles: "any",
  },
  ({ text, approvals }) => {
    if (
      /\bnita[- ]?(approved|accredited|registered)\b|\bapproved (by )?nita\b/i.test(text) &&
      !approvals?.testingCentreApprovalRef
    )
      throw forbidden("claim of NITA approval requires a recorded approval reference");
    if (
      /\bnita\b.*\b(certificate|certified|certification)\b/i.test(text) &&
      !approvals?.certificationAuthorisationRef
    )
      throw forbidden(
        "LMS results must not be presented as official NITA certification without authorisation",
      );
    return { allowed: true };
  },
);
