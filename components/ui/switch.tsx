"use client";
import * as React from "react";
import { Switch as S } from "radix-ui";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: React.ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        // Off track is #888 (3.5:1 against white, enough for a non-text control); 24 px tall for the target size.
        "inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full bg-mute p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-link focus-visible:ring-offset-2 data-[state=checked]:bg-ink disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <S.Thumb className="block size-5 rounded-full bg-white shadow-2 transition-transform duration-150 data-[state=checked]:translate-x-4" />
    </S.Root>
  );
}
