import { defineService } from "../../core/service";

export interface IntegrationSettingsOutput {
  safe: Record<string, string>;
  maskedKeys: string[];
  secretsInUrls: string[];
  plaintextSecretWarnings: string[];
}

const SECRET_KEY =
  /(secret|token|password|passwd|pwd|api[-_]?key|private[-_]?key|credential|signing[-_]?key|client[-_]?secret)/i;
const URL_CRED = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^@\s]+@/i;
const URL_QUERY_SECRET = /[?&](token|key|secret|password|api_key|access_token|sig)=([^&#\s]+)/i;

/** Returns integration settings that are safe to display: secret-looking values are masked, and credentials embedded in URLs are found and removed. */
export default defineService<{ settings: Record<string, string> }, IntegrationSettingsOutput>(
  {
    code: "POE-ADM-018",
    name: "Configure integration settings without exposing secrets",
    roles: ["institution_admin", "system_admin", "auditor", "qa_officer"],
  },
  ({ settings }) => {
    const safe: Record<string, string> = {};
    const maskedKeys: string[] = [];
    const urls: string[] = [];
    const warn: string[] = [];
    for (const [k, v] of Object.entries(settings)) {
      if (SECRET_KEY.test(k)) {
        safe[k] = v ? "••••••••" : "";
        maskedKeys.push(k);
        if (v && !/^(vault|env|secret):\/\//i.test(v))
          warn.push(`${k} holds a plaintext value; reference a secret store instead`);
        continue;
      }
      let val = v;
      if (URL_CRED.test(val)) {
        val = val.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/\s]+@/i, "$1••••@");
        urls.push(k);
      }
      if (URL_QUERY_SECRET.test(val)) {
        val = val.replace(
          /([?&](?:token|key|secret|password|api_key|access_token|sig)=)[^&#\s]+/gi,
          "$1••••",
        );
        if (!urls.includes(k)) urls.push(k);
      }
      safe[k] = val;
    }
    return {
      safe,
      maskedKeys: maskedKeys.sort(),
      secretsInUrls: urls.sort(),
      plaintextSecretWarnings: warn.sort(),
    };
  },
);
