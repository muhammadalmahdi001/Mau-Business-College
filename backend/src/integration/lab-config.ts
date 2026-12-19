import { getSetting } from "../lib/settings.js";
import { resolveLabUrl } from "./lab-config-rules.js";

/** A22 (DEV006) — one place that answers "where is the Virtual Lab?" (setting first, then env). Never throws: a broken settings read falls back to env. */
export async function getLabConnection() {
  let setting: { baseUrl?: string } | undefined;
  try {
    setting = await getSetting("integration.lab");
  } catch {
    setting = undefined;
  }
  return resolveLabUrl(setting, process.env.VBL_INTEGRATION_URL);
}
