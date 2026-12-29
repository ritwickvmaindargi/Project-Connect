"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, ApiError } from "./api";

export interface Me {
  account: { id: string; email: string; emailVerified: boolean; adultConfirmed: boolean; platformRole: "user" | "moderator" | "admin" };
  profile: any;
  applyReadiness: string[];
  memberships: { companyId: string; role: string; name: string; verificationStatus: string; type: string }[];
  unreadNotifications: number;
  /** Chats with unread direct messages. */
  unreadMessages: number;
  /** Not told yet that members see who viewed their profile. */
  profileViewsNotice: boolean;
  /** Not told yet that profiles can appear on Google. */
  googleListingNotice: boolean;
}
interface Session {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<void>;
}
const Ctx = createContext<Session>({ me: null, loading: true, refresh: async () => {} });

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("/me"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return <Ctx.Provider value={{ me, loading, refresh }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
/** Admins and moderators use console-only accounts: no profile, posts, follows or applications. */
export const isStaff = (me: Me | null | undefined) => !!me && me.account.platformRole !== "user";
