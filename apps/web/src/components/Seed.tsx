"use client";
import { createContext, useContext } from "react";

/**
 * What the server already read for a visitor who is not signed in, keyed by API path (GS1). `useApi` starts from it, so the
 * page arrives with its full text. Members get no seed: their pages load in the browser as before.
 */
const Ctx = createContext<{ guest: boolean; data: Record<string, unknown> }>({ guest: false, data: {} });
export function Seed({ data = {}, guest = false, children }: { data?: Record<string, unknown>; guest?: boolean; children: React.ReactNode }) {
  return <Ctx.Provider value={{ guest, data }}>{children}</Ctx.Provider>;
}
export const useSeed = <T,>(path: string | null) => (useContext(Ctx).data[path ?? ""] as T | undefined) ?? null;
/** True when the server saw no sign-in cookie, so there is no need to wait for /me before showing the visitor's page. */
export const useGuest = () => useContext(Ctx).guest;
