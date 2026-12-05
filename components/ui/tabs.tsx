"use client";
import * as React from "react";
import { Tabs as T } from "radix-ui";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof T.List>) {
  return (
    <T.List
      className={cn("inline-flex h-8 items-center gap-0.5 rounded-sm bg-canvas-soft-2 p-0.5 shadow-hairline", className)}
      {...props}
    />
  );
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        "inline-flex h-7 max-sm:h-11 pointer-coarse:h-11 items-center gap-1.5 rounded-[4px] px-2.5 text-body-sm text-body transition-colors duration-150 hover:text-ink",
        "data-[state=active]:bg-canvas data-[state=active]:text-ink data-[state=active]:shadow-2 [&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}
export const TabsContent = T.Content;
