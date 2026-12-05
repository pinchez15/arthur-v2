"use client";
import { useEffect } from "react";
import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { useSessionStore } from "@/lib/client/session";
import { setAccount } from "@/lib/client/account";
import { clerkLocalization } from "@/lib/client/clerk-localization";

function Watch() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      setAccount(false);
      void useSessionStore.getState().load();
      return;
    }
    // A fresh token is now in the session cookie; reload who is signed in.
    void getToken().then(() => useSessionStore.getState().load());
  }, [isLoaded, isSignedIn, getToken]);
  return null;
}

export function ClerkRefresher() {
  return (
    <ClerkProvider localization={clerkLocalization}>
      <Watch />
    </ClerkProvider>
  );
}
