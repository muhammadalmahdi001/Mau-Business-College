// One container per Worker. Every string var/secret on the Worker is passed to the container.
import { Container, getContainer } from "@cloudflare/containers";

export class AppContainer extends Container {
  constructor(ctx, env) {
    super(ctx, env);
    this.defaultPort = Number(env.CONTAINER_PORT);
    this.sleepAfter = env.SLEEP_AFTER;
    this.envVars = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === "string"));
  }
}

export default {
  async fetch(request, env) {
    const app = getContainer(env.APP);
    const headers = new Headers(request.headers);
    const ip = request.headers.get("cf-connecting-ip");
    if (ip) headers.set("x-forwarded-for", ip);
    headers.set("x-forwarded-proto", "https");
    try {
      await app.startAndWaitForPorts({
        ports: [Number(env.CONTAINER_PORT)],
        cancellationOptions: { portReadyTimeoutMS: 240000 },
      });
      return await app.fetch(new Request(request, { headers }));
    } catch (err) {
      console.error(err);
      return new Response("Service is starting, retry shortly", {
        status: 503,
        headers: { "retry-after": "15" },
      });
    }
  },
};
