"use client";
import { useEffect } from "react";
import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ClerkSession } from "./clerk-session";

export function Providers({ children }: { children: React.ReactNode }) {
  // Offline support for local projects (PRD §7.1). Off in dev so hot reload never serves stale code.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.18, ease: [0.25, 1, 0.5, 1] }}>
      <TooltipProvider>
        {children}
        <ClerkSession />
        <Toaster
          position="bottom-right"
          toastOptions={{
            className: "!rounded-md !shadow-4 !border-0 !font-sans !text-body-sm !bg-canvas !text-ink",
          }}
        />
      </TooltipProvider>
    </MotionConfig>
  );
}
