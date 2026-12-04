"use client";
import * as React from "react";
import { DropdownMenu as M } from "radix-ui";
import { cn } from "@/lib/utils";

export const DropdownMenu = M.Root;
export const DropdownMenuTrigger = M.Trigger;
export function DropdownMenuContent({ className, ...props }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        sideOffset={4}
        className={cn(
          "z-50 min-w-44 rounded-md bg-canvas p-1 shadow-5 data-[state=open]:animate-[fade-in_120ms_ease-out]",
          className,
        )}
        {...props}
      />
    </M.Portal>
  );
}
export function DropdownMenuItem({
  className,
  destructive,
  ...props
}: React.ComponentProps<typeof M.Item> & { destructive?: boolean }) {
  return (
    <M.Item
      className={cn(
        "flex h-8 cursor-pointer select-none items-center gap-2 rounded-sm px-2 text-body-sm outline-none data-[highlighted]:bg-canvas-soft-2 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-body",
        destructive ? "text-error-deep [&_svg]:text-error-deep" : "text-ink",
        className,
      )}
      {...props}
    />
  );
}
export function DropdownMenuSeparator() {
  return <M.Separator className="my-1 h-px bg-hairline" />;
}
export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof M.Label>) {
  return <M.Label className={cn("eyebrow px-2 py-1.5", className)} {...props} />;
}
