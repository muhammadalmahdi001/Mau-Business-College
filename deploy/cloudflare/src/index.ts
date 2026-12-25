// Cloudflare entry point: serves the SPA from static assets and forwards /api/* to the API container.
// Secrets (set by the deploy workflow): DATABASE_URL, JWT_SECRET, FRONTEND_ORIGIN, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD.
import { Container, getContainer } from "@cloudflare/containers";

const API_PORT = 4000;

export class ApiContainer extends Container {
  defaultPort = API_PORT;
  // Keep the API (and its scheduled jobs) warm; the first request after a long idle period cold-starts it.
  sleepAfter = "24h";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(ctx: any, env: any) {
    super(ctx, env);
    this.envVars = {
      NODE_ENV: "production",
      PORT: String(API_PORT),
      TRUST_PROXY: "1",
      DB_POOL_SIZE: "5",
      UPLOAD_DIR: "/app/uploads",
      REMINDER_SCHEDULER_ENABLED: "true",
      DATABASE_URL: env.DATABASE_URL,
      JWT_SECRET: env.JWT_SECRET,
      FRONTEND_ORIGIN: env.FRONTEND_ORIGIN,
      SEED_ADMIN_EMAIL: env.SEED_ADMIN_EMAIL,
      SEED_ADMIN_PASSWORD: env.SEED_ADMIN_PASSWORD,
    };
  }
}

export default {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async fetch(request: Request, env: any): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }
    const api = getContainer(env.API);
    const headers = new Headers(request.headers);
    const ip = request.headers.get("cf-connecting-ip");
    if (ip) headers.set("x-forwarded-for", ip);
    headers.set("x-forwarded-proto", "https");
    try {
      // First start also runs `prisma migrate deploy` and the admin seed, so allow plenty of time.
      await api.startAndWaitForPorts({
        ports: [API_PORT],
        cancellationOptions: { portReadyTimeoutMS: 240_000 },
      });
      return await api.fetch(new Request(request, { headers }));
    } catch (err) {
      console.error(err);
      return new Response(JSON.stringify({ error: "API is starting or unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json", "retry-after": "15" },
      });
    }
  },
};
