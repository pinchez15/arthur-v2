"use client";
import * as React from "react";
import { Switch as S } from "radix-ui";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: React.ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        "inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-hairline-strong/60 p-0.5 transition-colors duration-150 data-[state=checked]:bg-ink disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <S.Thumb className="block size-4 rounded-full bg-white shadow-2 transition-transform duration-150 data-[state=checked]:translate-x-4" />
    </S.Root>
  );
}
