"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { verifyAccess } from "./auth";
import { AccessError, type AppRole } from "./rbac";
type AuthState = {
  status: "checking" | "signed-out" | "authorized" | "blocked" | "error";
  session: Session | null;
  role: AppRole | null;
  message: string;
};
const signedOut: AuthState = {
  status: "signed-out",
  session: null,
  role: null,
  message: "",
};
export function useWorkspaceAuth() {
  const [state, setState] = useState<AuthState>({
    ...signedOut,
    status: supabase ? "checking" : "signed-out",
  });
  const revision = useRef(0);
  const refreshAccess = useCallback(async () => {
    if (!supabase) return;
    const request = ++revision.current;
    setState((previous) =>
      previous.status === "authorized"
        ? previous
        : { ...previous, status: "checking", role: null, message: "" },
    );
    let session: Session | null = null;
    try {
      const result = await supabase.auth.getSession();
      if (result.error)
        throw new AccessError(
          401,
          "Your session could not be restored. Please sign in again.",
        );
      session = result.data.session;
      if (!session) {
        if (revision.current === request) setState(signedOut);
        return;
      }
      const access = await verifyAccess(supabase, session.access_token);
      if (revision.current === request)
        setState({
          status: "authorized",
          session: { ...session, user: access.user },
          role: access.role,
          message: "",
        });
    } catch (error) {
      if (revision.current !== request) return;
      const status = error instanceof AccessError ? error.status : 503;
      setState({
        status:
          status === 401 ? "signed-out" : status === 403 ? "blocked" : "error",
        session: status === 401 ? null : session,
        role: null,
        message:
          error instanceof Error
            ? error.message
            : "Could not verify access. Try again.",
      });
    }
  }, []);
  useEffect(() => {
    if (!supabase) return;
    let timer: ReturnType<typeof setTimeout>;
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        revision.current++;
        clearTimeout(timer);
        setState((previous) =>
          !session
            ? signedOut
            : previous.status === "authorized" &&
                previous.session?.user.id === session.user.id
              ? { ...previous, session }
              : { ...signedOut, status: "checking", session },
        );
        // Supabase auth callbacks run under its session lock; verify after it releases.
        if (session) timer = setTimeout(() => void refreshAccess(), 0);
      },
    );
    const check = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void refreshAccess();
    };
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    const interval = setInterval(check, 60_000);
    return () => {
      revision.current++;
      clearTimeout(timer);
      clearInterval(interval);
      listener.subscription.unsubscribe();
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [refreshAccess]);
  const signOut = useCallback(async () => {
    if (!supabase) return;
    revision.current++;
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw new Error("Could not sign out. Please try again.");
    revision.current++;
    setState(signedOut);
  }, []);
  return { ...state, refreshAccess, signOut };
}
