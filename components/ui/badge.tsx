import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2 h-5 text-caption font-medium whitespace-nowrap [&_svg]:size-3",
  {
    variants: {
      tone: {
        neutral: "bg-canvas-soft-2 text-body shadow-hairline",
        info: "bg-link-bg-soft text-link-deep",
        success: "bg-cyan-soft/60 text-[#0b6b55]",
        warning: "bg-warning-soft text-warning-deep",
        danger: "bg-error-soft text-error-deep",
        violet: "bg-violet-soft/70 text-violet-deep",
        ink: "bg-ink text-white",
      },
      mono: { true: "font-mono font-normal", false: "" },
    },
    defaultVariants: { tone: "neutral", mono: false },
  },
);

export function Badge({
  className,
  tone,
  mono,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone, mono }), className)} {...props} />;
}
