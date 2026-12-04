"use client";
import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.18, ease: [0.25, 1, 0.5, 1] }}>
      <TooltipProvider>
        {children}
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
