import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";

type AuthContextValue = {
  client: SupabaseClient | null;
  session: Session | null;
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  memberAccess: MemberAccess | null;
  authError: string | null;
  signOut: () => Promise<string | null>;
};

export type MemberAccess = {
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  posting_blocked: boolean;
  commenting_blocked: boolean;
  restriction_expires_at: string | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = getSupabaseClient();
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(client));
  const [isAdmin, setIsAdmin] = useState(false);
  const [memberAccess, setMemberAccess] = useState<MemberAccess | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;

    let mounted = true;
    let authEventHandled = false;
    const refreshAccess = async (nextSession: Session | null) => {
      if (!nextSession?.user) {
        if (mounted) {
          setIsAdmin(false);
          setMemberAccess(null);
        }
        return;
      }
      try {
        const [roleResult, accessResult] = await Promise.all([
          client.rpc("is_journal_admin"),
          client.rpc("member_access_status"),
        ]);
        if (!mounted) return;
        setIsAdmin(!roleResult.error && roleResult.data === true);
        const accessRows = accessResult.data as MemberAccess[] | null;
        setMemberAccess(!accessResult.error && accessRows?.length ? accessRows[0] : null);
        if (roleResult.error || accessResult.error) setAuthError("Account permissions could not be verified. Please refresh and try again.");
      } catch {
        if (mounted) {
          setIsAdmin(false);
          setMemberAccess(null);
          setAuthError("A network error prevented account permission verification.");
        }
      }
    };
    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted || event === "INITIAL_SESSION") return;
      authEventHandled = true;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(true);
      setAuthError(null);
      void refreshAccess(nextSession).finally(() => {
        if (mounted) setLoading(false);
      });
    });

    void (async () => {
      try {
        const { data, error } = await client.auth.getSession();
        if (!mounted || authEventHandled) return;
        if (error) {
          setAuthError("Your saved session could not be checked. Please sign in again.");
          setLoading(false);
          return;
        }
        if (!data.session) {
          setSession(null);
          setUser(null);
          setLoading(false);
          return;
        }

        const { data: verified, error: verificationError } = await client.auth.getUser();
        if (!mounted || authEventHandled) return;
        if (verificationError || !verified.user) {
          setSession(null);
          setUser(null);
          setAuthError("We could not verify your saved session. Please sign in again.");
          setLoading(false);
          return;
        }

        setSession(data.session);
        setUser(verified.user);
        await refreshAccess(data.session);
        if (!mounted) return;
        setLoading(false);
      } catch {
        if (!mounted || authEventHandled) return;
        setAuthError("A network error prevented session verification. Please sign in again.");
        setLoading(false);
      }
    })();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [client]);

  async function signOut() {
    if (!client) return "Authentication is not configured yet.";
    try {
      const { error } = await client.auth.signOut();
      if (error) return "Sign out failed. Please try again.";
      setSession(null);
      setUser(null);
      setIsAdmin(false);
      setMemberAccess(null);
      setAuthError(null);
      return null;
    } catch {
      return "A network error prevented sign out. Please try again.";
    }
  }

  return (
    <AuthContext.Provider value={{ client, session, user, loading, isAdmin, memberAccess, authError, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}