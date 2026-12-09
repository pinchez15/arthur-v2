"use client";
// Keeps a signed-in user's Clerk session fresh (its token lasts a minute) on every page, by
// running Clerk's browser client. It loads only for someone who has signed in on this browser,
// so a visitor who only uses local projects never contacts Clerk (PRD §7.1).
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { hasAccount } from "@/lib/client/account";

const ClerkRefresher = dynamic(() => import("./clerk-refresher").then((m) => m.ClerkRefresher), { ssr: false });

export function ClerkSession() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const check = () => setOn(!!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && hasAccount() && !location.pathname.startsWith("/sign-"));
    check();
    window.addEventListener("truefield:account", check);
    return () => window.removeEventListener("truefield:account", check);
  }, []);
  return on ? <ClerkRefresher /> : null;
}
