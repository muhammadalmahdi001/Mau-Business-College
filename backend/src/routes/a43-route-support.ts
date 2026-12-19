// A43 — small route helpers shared by the three routers.
export const pickTable = <T extends { rows: unknown[] }>(t: T) => t;
