import { useEffect, useState } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { AuthContext, useAuth, type AuthProviderProps } from "@/hooks/auth-context";
const PASSWORD_RECOVERY_KEY = "splity-password-recovery";

function isBrowserPasswordRecovery() {
  return (
    typeof window !== "undefined" && window.sessionStorage.getItem(PASSWORD_RECOVERY_KEY) === "true"
  );
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(isBrowserPasswordRecovery);

  useEffect(() => {
    const setRecoveryMode = (enabled: boolean) => {
      setIsPasswordRecovery(enabled);
      if (enabled) {
        window.sessionStorage.setItem(PASSWORD_RECOVERY_KEY, "true");
      } else {
        window.sessionStorage.removeItem(PASSWORD_RECOVERY_KEY);
      }
    };

    const handleAuthEvent = (event: AuthChangeEvent, newSession: Session | null) => {
      setSession(newSession);
      setLoading(false);

      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        if (window.location.pathname !== "/reset-password") {
          window.location.replace("/reset-password");
        }
        return;
      }

      if (event === "SIGNED_OUT") {
        setRecoveryMode(false);
      }

      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        setIsPasswordRecovery(isBrowserPasswordRecovery());
      }
    };

    // Register listener first, then hydrate the current session.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(handleAuthEvent);

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setIsPasswordRecovery(isBrowserPasswordRecovery());
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const clearPasswordRecovery = () => {
    setIsPasswordRecovery(false);
    window.sessionStorage.removeItem(PASSWORD_RECOVERY_KEY);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        isPasswordRecovery,
        clearPasswordRecovery,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// Keep the original module path compatible with routes and components that
// still import useAuth from this provider module.
export { useAuth };
