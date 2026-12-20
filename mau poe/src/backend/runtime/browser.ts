import { createRequire } from "node:module";
import { hashPassword } from "../core/crypto";
import type { Role } from "../core/types";
import { C } from "./collections";
import type { Scratch } from "./scratch";

/** Playwright is optional: browser probes report themselves skipped (never passed) when it or Chromium is missing. */
export interface Browser {
  newContext(o?: any): Promise<any>;
  close(): Promise<void>;
}
export async function launchBrowser(): Promise<Browser | null> {
  try {
    const req = createRequire(import.meta.url ?? __filename);
    let pw: any;
    try {
      pw = req("playwright");
    } catch {
      pw = req(`${process.env.POE_PLAYWRIGHT_PATH ?? "/usr/lib/node_modules"}/playwright`);
    }
    return await pw.chromium.launch({ args: ["--no-sandbox"] });
  } catch {
    return null;
  }
}
/** Adds a sign-in account whose actor id matches a record in the instance, so the real console login form works. */
export function addLoginUser(
  sc: Scratch,
  username: string,
  password: string,
  actorId: string,
  roles: Role[],
): void {
  sc.rt.store.put(C.users, username, {
    username,
    actorId,
    roles,
    passwordHash: hashPassword(password),
    mfa: null,
    createdAt: sc.clock.now.toISOString(),
  });
}
/** Fills the real sign-in form and waits for the console shell. */
export async function signIn(
  page: any,
  baseUrl: string,
  username: string,
  password: string,
): Promise<void> {
  await page.goto(baseUrl + "/");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForSelector('nav[aria-label="Features"]', { timeout: 15000 });
}
