import { createContext, useContext } from "react";

export const EffectiveRoleContext = createContext<readonly string[] | null>(null);

export function useEffectiveRoles(): readonly string[] {
  return useContext(EffectiveRoleContext) ?? [];
}
