import { defineService } from "../../core/service";
/**
 * Guard against unauthorised automation of regulator portals. Logging in to a third-party portal with robot sessions, scripted browsers or shared staff credentials is refused unless a written authorisation exists AND names a supported
 * method (api_key, oauth_client, sftp_dropbox, or portal_batch_upload). Screen-scraping and credential sharing are never approved, regardless of paperwork.
 */
const SUPPORTED = ["api_key", "oauth_client", "sftp_dropbox", "portal_batch_upload"] as const;
const FORBIDDEN = ["scripted_login", "screen_scrape", "shared_credentials", "captcha_bypass"];
export default defineService<
  {
    portal: string;
    method: string;
    authorisation?: {
      reference: string;
      grantedBy: string;
      date: string;
      expires?: string;
      methods: string[];
    };
  },
  { allowed: boolean; reasons: string[] }
>(
  {
    code: "POE-INT-022",
    name: "Avoid unauthorized portal automation",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  ({ portal, method, authorisation }, ctx) => {
    const r: string[] = [];
    if (FORBIDDEN.includes(method)) r.push(`'${method}' is never permitted`);
    else if (!(SUPPORTED as readonly string[]).includes(method))
      r.push(`'${method}' is not a supported method (${SUPPORTED.join(", ")})`);
    if (!authorisation) r.push("written authorisation from the portal operator is required");
    else {
      if (!authorisation.reference?.trim() || !authorisation.grantedBy?.trim())
        r.push("authorisation needs a reference and who granted it");
      if (Number.isNaN(Date.parse(authorisation.date))) r.push("authorisation date is invalid");
      if (authorisation.expires && Date.parse(authorisation.expires) < ctx.now().getTime())
        r.push("authorisation has expired");
      if (!authorisation.methods?.includes(method))
        r.push(`authorisation does not cover method '${method}'`);
    }
    const allowed = !r.length;
    ctx.rt?.audit({
      actor: ctx.actor.id,
      action: allowed
        ? "integration.portal_automation_allowed"
        : "integration.portal_automation_refused",
      entity: "portal",
      entityId: portal,
      data: { method, reasons: r },
    });
    return { allowed, reasons: r };
  },
);
