import { PANELS } from "../panels/specs/registry";

/**
 * The server identifies every task by an internal code (the API keeps them: integrations rely on them). People must never have to read
 * one. Anything shown on screen or saved to a file passes through here: a known code becomes the task's title, an unknown one a plain phrase.
 */
const CODE = /\b(?:POE|FEAT|TST|AUTO)-[A-Z]{2,7}-\d{2,4}\b|\bFEAT-\d{3,4}\b/g;
let NAMES: Map<string, string> | null = null;
const names = () => (NAMES ??= new Map(PANELS.map((p) => [p.code, p.title])));
export const scrubCodes = (text: string): string =>
  text.replace(CODE, (c) => names().get(c) ?? "another task");
/** Same, for any value that is about to be shown. Non-strings are returned unchanged. */
export const friendly = <T>(v: T): T =>
  typeof v === "string" ? (scrubCodes(v) as unknown as T) : v;
export const hasCode = (text: string): boolean => {
  CODE.lastIndex = 0;
  return CODE.test(text);
};
