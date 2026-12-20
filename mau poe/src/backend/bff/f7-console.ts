import { ALL_SERVICES } from "../services";
import { dispatch, type RouteModule } from "./dash-kit";
import { personasFor } from "./personas";

/** Which services this person's roles may run. The server still checks every call; this only decides what the Console offers. */
export function consoleCatalog(roles: string[]) {
  const mine = new Set(roles);
  return ALL_SERVICES.filter(
    (s) => s.meta.roles === "any" || (s.meta.roles as string[]).some((r) => mine.has(r)),
  ).map((s) => ({ code: s.meta.code, name: s.meta.name }));
}

export const routes: RouteModule = async (input) =>
  dispatch(input, [
    [
      "GET",
      "/console/catalog",
      ({ input: i }) => {
        const personas = personasFor(i.c.actor) as string[];
        return {
          staff: personas.some((p) => p !== "learner"),
          services: consoleCatalog(i.c.actor.roles as string[]),
        };
      },
    ],
  ]);
