import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { logActivity } from "@/hooks/useActivityLogs";
import { User, Session } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { Sentry } from "@/lib/sentry-browser";

import { TeamRole } from "@/data/teams";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  team: TeamRole;
  avatarUrl?: string | null;
  /**
   * The tenant the app should read and write. While a support session is open
   * this is the customer's tenant, so everything downstream lands in the right
   * workspace without each caller having to know about support access.
   */
  tenantId: string | null;
  /** The person's own tenant, unchanged by a support session. */
  homeTenantId: string | null;
  /** Set only while working inside someone else's workspace. */
  supportTenantId: string | null;
  /** When the support session's grant runs out. */
  supportExpiresAt?: string | null;
}

interface AuthContextType {
  currentUser: AuthUser | null;
  session: Session | null;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  loginWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  signup: (
    email: string,
    password: string,
    name: string,
    team: TeamRole,
  ) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
  isLoading: boolean;
  /**
   * Set when someone authenticated successfully but has no Handover account —
   * the likely outcome of signing in with a Google account an admin has not set
   * up yet. Without this the sign-in screen would just silently reappear.
   */
  accessError: string | null;
}

/**
 * A missing profile and an unreachable database look the same to a caller but
 * must be handled differently: the first means no access, the second means try
 * again later and on no account sign the person out.
 */
type ProfileLookup =
  { status: "ok"; user: AuthUser } | { status: "missing" } | { status: "unavailable" };

const NO_ACCOUNT_MESSAGE =
  "That account isn't set up for Handover yet. Ask a workspace admin to add you under Settings → Users, then sign in again.";

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  // Never let a slow/hanging network call block the app shell forever
  const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

  // Fetch user profile and role
  const buildProfileResult = (
    profile: any,
    roleRows: string[],
    supportTenant: string | null,
    supportRole: string | null,
    supportExpiresAt: string | null,
  ): ProfileLookup => {
    const ROLE_RANK = ["super_admin", "superadmin", "admin", "manager"];
    const topRole = ROLE_RANK.find((r) => roleRows.includes(r)) ?? roleRows[0] ?? null;
    const team = (supportRole || topRole || profile.team) as TeamRole;
    const homeTenantId = profile.tenant_id ?? null;
    return {
      status: "ok",
      user: {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        team,
        avatarUrl: profile.avatar_url ?? null,
        tenantId: supportTenant ?? homeTenantId,
        homeTenantId,
        supportTenantId: supportTenant,
        supportExpiresAt: supportTenant ? supportExpiresAt : null,
      },
    };
  };

  // Server-side fallback: bypasses PostgREST JWT validation (PGRST303 clock skew)
  const fetchProfileViaServer = async (): Promise<ProfileLookup> => {
    try {
      const { data: { session: s } } = await supabase.auth.getSession();
      if (!s?.access_token) return { status: "unavailable" };
      const res = await fetch("/api/public/me", {
        headers: { Authorization: `Bearer ${s.access_token}` },
      });
      if (res.status === 404) return { status: "missing" };
      if (!res.ok) return { status: "unavailable" };
      const body = await res.json();
      if (body.status !== "ok") return { status: body.status ?? "unavailable" };
      const roleRows = (body.roles ?? []).map((r: any) => r.role);
      return buildProfileResult(body.profile, roleRows, body.support_tenant_id, null, null);
    } catch (e) {
      console.error("Server profile fallback failed:", e);
      return { status: "unavailable" };
    }
  };

  const fetchUserProfile = async (userId: string): Promise<ProfileLookup> => {
    try {
      // Fetch profile
      const { data: profile, error: profileError } = await withTimeout(
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle() as any,
        8000,
        { data: null, error: { message: "timeout" } } as any,
      );

      // PGRST303 "JWT issued at future" — DB clock skew, bypass via server route
      if ((profileError as any)?.code === "PGRST303") {
        console.warn("PGRST303 clock skew detected, using server fallback");
        return fetchProfileViaServer();
      }

      if (profileError || !profile) {
        if (profileError) {
          console.error("Error fetching profile:", profileError);
          return { status: "unavailable" };
        }
        return { status: "missing" };
      }

      // Fetch role from user_roles table
      const { data: roleData } = await withTimeout(
        supabase.from("user_roles").select("role").eq("user_id", userId) as any,
        8000,
        { data: null, error: null } as any,
      );
      const roleRows = ((roleData as { role: string }[] | null) ?? []).map((r) => r.role);

      const { data: session, error: sessionError } = await withTimeout(
        (supabase as any).rpc("my_support_session").maybeSingle(),
        8000,
        { data: null, error: null } as any,
      );
      let supportTenant: string | null = (session as any)?.tenant_id ?? null;
      const supportRole: string | null = (session as any)?.role ?? null;
      const supportExpiresAt: string | null = (session as any)?.expires_at ?? null;
      if (sessionError) {
        const { data } = await withTimeout(
          (supabase as any).rpc("active_support_tenant", { _user_id: userId }),
          8000,
          { data: null, error: null } as any,
        );
        supportTenant = (data as string | null) ?? null;
      }

      return buildProfileResult(profile, roleRows, supportTenant, supportRole, supportExpiresAt);
    } catch (error) {
      console.error("Error in fetchUserProfile:", error);
      return { status: "unavailable" };
    }
  };

  const recordLogin = async (userId: string, email: string) => {
    await supabase
      .from("profiles")
      .update({ last_login: new Date().toISOString() })
      .eq("id", userId);
    logActivity({ action_type: "user", category: "auth", description: `User logged in: ${email}` });
  };

  /**
   * Authenticated with the identity provider, but there is no account here. End
   * the session so the app never sits signed-in-but-empty, and say why.
   */
  const denyAccess = async () => {
    setAccessError(NO_ACCOUNT_MESSAGE);
    await supabase.auth.signOut();
    setCurrentUser(null);
  };

  // Track the profile we already resolved so transient failures never sign the user out
  const currentUserRef = React.useRef<AuthUser | null>(null);
  currentUserRef.current = currentUser;

  useEffect(() => {
    let mounted = true;
    // Hard safety net: never keep the splash spinner longer than 10s
    const splashTimer = setTimeout(() => {
      if (mounted) setIsLoading(false);
    }, 10000);

    // Set up auth state listener FIRST
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);

      // Only an explicit sign-out clears the user
      if (event === "SIGNED_OUT" || !session?.user) {
        if (event === "SIGNED_OUT" || !session) {
          setCurrentUser(null);
        }
        setIsLoading(false);
        return;
      }

      // Token refreshes / tab focus events must not re-fetch or reset an existing profile
      if (currentUserRef.current?.id === session.user.id) {
        setIsLoading(false);
        return;
      }

      // Defer profile fetch to avoid blocking the auth callback
      setTimeout(async () => {
        const lookup = await fetchUserProfile(session.user.id);
        if (!mounted) return;
        if (lookup.status === "ok") {
          setCurrentUser(lookup.user);
          setAccessError(null);
          Sentry.setUser({ id: lookup.user.id, email: lookup.user.email });
          Sentry.setTag("tenant_id", lookup.user.tenantId ?? "unknown");
          // Password sign-in records this itself; this covers the SSO redirect,
          // which lands here rather than in login().
          if (session.user.app_metadata?.provider !== "email") {
            void recordLogin(lookup.user.id, lookup.user.email);
          }
        } else if (lookup.status === "missing") {
          await denyAccess();
        }
        // "unavailable" keeps the previous user rather than logging them out
        setIsLoading(false);
      }, 0);
    });

    // THEN check for existing session
    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        if (!mounted) return;
        setSession(session);
        if (session?.user) {
          const lookup = await fetchUserProfile(session.user.id);
          if (!mounted) return;
          if (lookup.status === "ok") setCurrentUser(lookup.user);
          else if (lookup.status === "missing") await denyAccess();
        }
      })
      .catch((e) => console.error("getSession failed:", e))
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
      clearTimeout(splashTimer);
      subscription.unsubscribe();
    };
  }, []);

  // A grant can be revoked or run out mid-session. The database stops honouring
  // it at once; reload so the screens stop showing the customer's workspace too.
  const supportTenantId = currentUser?.supportTenantId ?? null;
  const supportExpiresAt = currentUser?.supportExpiresAt ?? null;
  useEffect(() => {
    if (!supportTenantId) return;
    let stopped = false;

    const check = async () => {
      const userId = currentUserRef.current?.id;
      if (!userId) return;
      try {
        const { data, error } = await (supabase as any).rpc("active_support_tenant", {
          _user_id: userId,
        });
        // A failed check proves nothing; only a definite answer moves anyone.
        if (stopped || error) return;
        if (((data as string | null) ?? null) !== supportTenantId) window.location.reload();
      } catch {
        // Offline or similar: try again on the next tick.
      }
    };

    const interval = window.setInterval(check, 60_000);
    const onFocus = () => {
      void check();
    };
    window.addEventListener("focus", onFocus);

    const msToExpiry = supportExpiresAt
      ? new Date(supportExpiresAt).getTime() - Date.now() + 1_000
      : NaN;
    const expiryTimer =
      msToExpiry > 0 && msToExpiry < 2_147_483_647
        ? window.setTimeout(check, msToExpiry)
        : undefined;

    return () => {
      stopped = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
    };
  }, [supportTenantId, supportExpiresAt]);

  const login = async (
    email: string,
    password: string,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      setAccessError(null);
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      if (data.user) {
        const lookup = await fetchUserProfile(data.user.id);
        if (lookup.status === "missing") {
          await denyAccess();
          return { success: false, error: NO_ACCOUNT_MESSAGE };
        }
        if (lookup.status === "unavailable") {
          return { success: false, error: "Could not load your profile. Please try again." };
        }
        if (lookup.status === "ok") {
          setCurrentUser(lookup.user);
          await recordLogin(data.user.id, email);
        }
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  };

  /**
   * Google sign-in through Supabase Auth. This is a full-page redirect out to Google
   * and back to the app, where onAuthStateChange picks the session up and resolves
   * the profile. Who may sign in is still decided by our own invite rules below.
   */
  const loginWithGoogle = async (): Promise<{ success: boolean; error?: string }> => {
    try {
      setAccessError(null);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
          queryParams: { prompt: "select_account" },
        },
      });

      if (error) {
        return { success: false, error: error.message ?? "Could not start Google sign-in" };
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  };

  const signup = async (
    email: string,
    password: string,
    name: string,
    team: TeamRole,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            name,
            team,
          },
        },
      });

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  };

  const logout = async () => {
    logActivity({ action_type: "user", category: "auth", description: `User logged out` });
    await supabase.auth.signOut();
    setCurrentUser(null);
    setSession(null);
    setAccessError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        session,
        login,
        loginWithGoogle,
        signup,
        logout,
        isAuthenticated: currentUser !== null,
        isLoading,
        accessError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
