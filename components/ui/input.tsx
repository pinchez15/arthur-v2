import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = "text", ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "h-9 w-full rounded-sm border border-hairline bg-canvas px-3 text-body-sm text-ink shadow-none transition-[border-color,box-shadow] duration-150",
        "placeholder:text-body/70 hover:border-hairline-strong focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-link/30",
        "disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error aria-invalid:ring-error/20",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";
