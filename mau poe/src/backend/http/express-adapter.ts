import { createGateway, type GatewayOptions } from "./gateway";
import type { Actor } from "../core/types";
/** Mount in the host Express app: app.use('/poe', poeRouter(resolveActor)). `resolveActor` MUST wrap the existing LMS session/JWT middleware. */
export function poeRouter(
  resolveActor: (req: any) => Actor | null | Promise<Actor | null>,
  options?: GatewayOptions,
) {
  const handle = createGateway(options);
  return async (req: any, res: any) => {
    const actor = await resolveActor(req);
    const r = await handle({
      method: req.method,
      path: "/poe" + (req.url ?? "").split("?")[0],
      body: req.body,
      actor,
    });
    res.status(r.status).json(r.body);
  };
}
