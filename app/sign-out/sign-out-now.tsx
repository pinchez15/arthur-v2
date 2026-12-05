"use client";
import { useEffect } from "react";
import { useClerk } from "@clerk/nextjs";
import { setAccount } from "@/lib/client/account";

export function SignOutNow() {
  const { signOut, loaded } = useClerk();
  useEffect(() => {
    setAccount(false);
    if (loaded) void signOut({ redirectUrl: "/projects" });
  }, [loaded, signOut]);
  return null;
}
