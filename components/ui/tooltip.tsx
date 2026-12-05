"use client";
import * as React from "react";
import { Tooltip as T } from "radix-ui";
import { cn } from "@/lib/utils";

export const TooltipProvider = T.Provider;
export const TooltipTrigger = T.Trigger;

export function TooltipContent({ className, side = "top", children }: { className?: string; side?: "top" | "bottom" | "left" | "right"; children: React.ReactNode }) {
  return (
    <T.Portal>
      <T.Content
        side={side}
        sideOffset={6}
        className={cn("z-50 flex max-w-64 items-center gap-1.5 rounded-sm bg-ink px-2 py-1 text-caption text-white shadow-4 data-[state=delayed-open]:animate-[fade-in_120ms_ease-out]", className)}
      >
        {children}
      </T.Content>
    </T.Portal>
  );
}

export function Tooltip({
  content,
  children,
  side = "top",
}: {
  /** With `content`, wraps children as the trigger. Without it, use TooltipTrigger/TooltipContent as children. */
  content?: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  if (content === undefined) return <T.Root delayDuration={300}>{children}</T.Root>;
  return (
    <T.Root delayDuration={300}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          className={cn(
            "z-50 max-w-64 rounded-sm bg-ink px-2 py-1 text-caption text-white shadow-4",
            "data-[state=delayed-open]:animate-[fade-in_120ms_ease-out]",
          )}
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
