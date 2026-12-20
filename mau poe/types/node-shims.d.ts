// Minimal ambient shims so the package typechecks where @types/node / @types/react are not installed.
// DELETE this file in the host repo, which already has the real type packages.
declare module "node:crypto" {
  export function createHash(a: string): {
    update(d: string | Uint8Array): { digest(e: "hex"): string };
  };
  export function createHmac(
    a: string,
    k: string,
  ): { update(d: string): { digest(e: "hex"): string } };
  export function randomBytes(n: number): Uint8Array;
  export function timingSafeEqual(a: any, b: any): boolean;
}
declare module "node:test" {
  const t: any;
  export const test: any;
  export const describe: any;
  export default t;
}
declare module "node:assert/strict" {
  const a: any;
  export default a;
}
declare const Buffer: { from(s: string): any };
declare const fetch: any;
declare const AbortController: any;
declare const File: any;
declare const Blob: any;
declare module "node:fs" {
  export function writeFileSync(p: string, d: string): void;
  export function readdirSync(p: string, o?: any): any;
  export function readFileSync(p: string, enc: string): string;
}
declare module "node:path" {
  export function join(...a: string[]): string;
}
declare const crypto: { randomUUID(): string };
