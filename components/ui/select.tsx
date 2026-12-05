"use client";
import * as React from "react";
import { Select as S } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  "aria-label": ariaLabel,
  id,
  size = "md",
}: {
  value: string | undefined;
  onValueChange: (v: string) => void;
  options: { value: string; label: React.ReactNode; hint?: string }[];
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  id?: string;
  size?: "sm" | "md";
}) {
  return (
    <S.Root value={value} onValueChange={onValueChange}>
      <S.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          "inline-flex w-full items-center justify-between gap-2 rounded-sm border border-hairline bg-canvas px-2.5 text-body-sm text-ink hover:border-hairline-strong data-[placeholder]:text-body",
          size === "sm" ? "h-8" : "h-9",
          className,
        )}
      >
        <span className="min-w-0 truncate"><S.Value placeholder={placeholder} /></span>
        <S.Icon>
          <ChevronDown className="size-3.5 text-body" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md bg-canvas p-1 shadow-5 data-[state=open]:animate-[fade-in_120ms_ease-out]"
        >
          <S.Viewport>
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                className="relative flex h-8 cursor-pointer select-none items-center gap-2 rounded-sm pl-7 pr-2 text-body-sm text-ink outline-none data-[highlighted]:bg-canvas-soft-2"
              >
                <S.ItemIndicator className="absolute left-2">
                  <Check className="size-3.5" />
                </S.ItemIndicator>
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint && <span className="ml-auto font-mono text-caption text-body">{o.hint}</span>}
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
