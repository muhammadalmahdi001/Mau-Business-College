export class PoeApiError extends Error {
  status: number;
  code: string | null;
  problems: string[] | null;
  requestId: string | null;
  body: unknown;
}
export interface PoeClientOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  userAgent?: string;
}
export class PoeClient {
  constructor(o: PoeClientOptions);
  request<T = any>(method: "GET" | "POST", path: string, body?: unknown): Promise<T>;
  get<T = any>(path: string): Promise<T>;
  post<T = any>(path: string, body?: unknown): Promise<T>;
  settingsOverview(): Promise<any>;
  setting(id: string): Promise<any>;
  accommodationQueue(): Promise<any>;
}
export function verifyWebhook(
  rawBody: string | Uint8Array,
  header: string | undefined,
  secrets: string | string[],
  opts?: { toleranceSeconds?: number; now?: () => number },
): { ok: boolean; reason?: string };
export function createWebhookHandler(o: {
  secrets: string[];
  onEvent: (event: any) => unknown;
  seen?: { has(id: string): boolean | Promise<boolean>; add(id: string): unknown };
  maxBodyBytes?: number;
  now?: () => number;
}): (
  req: import("node:http").IncomingMessage,
  res: import("node:http").ServerResponse,
) => Promise<void>;
