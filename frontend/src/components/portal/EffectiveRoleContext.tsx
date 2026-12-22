import { createContext, useContext } from "react";

export type EffectiveRoleGrant = {
  role: string;
  screenPaths: readonly string[];
  apiPermissions: readonly string[];
};

export const EffectiveRoleContext = createContext<readonly string[] | null>(null);
export const EffectiveRoleGrantContext = createContext<readonly EffectiveRoleGrant[]>([]);
export const DeniedScreenContext = createContext<readonly string[]>([]);

export function useEffectiveRoles(): readonly string[] {
  return useContext(EffectiveRoleContext) ?? [];
}

export function useEffectiveRoleGrants(): readonly EffectiveRoleGrant[] {
  return useContext(EffectiveRoleGrantContext);
}

export function useDeniedScreens(): readonly string[] {
  return useContext(DeniedScreenContext);
}
