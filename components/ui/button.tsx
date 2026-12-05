import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// In-app buttons use the 6px radius. The pill variant is for the landing page and first-run only.
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-[background-color,box-shadow,color,opacity] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer select-none",
  {
    variants: {
      variant: {
        primary: "bg-ink text-white hover:bg-[#383838] active:bg-black",
        secondary: "bg-canvas text-ink shadow-hairline hover:bg-canvas-soft-2 active:bg-hairline",
        ghost: "text-body hover:bg-canvas-soft-2 hover:text-ink active:bg-hairline",
        destructive: "bg-error-deep text-white hover:bg-[#a80000]",
        link: "text-link underline-offset-4 hover:underline px-0 h-auto",
      },
      size: {
        sm: "h-8 rounded-sm px-2.5 text-body-sm max-sm:h-11 pointer-coarse:h-11",
        md: "h-9 rounded-sm px-3 text-body-sm max-sm:h-11 pointer-coarse:h-11",
        lg: "h-10 rounded-sm px-4 text-body-sm",
        icon: "size-8 rounded-sm max-sm:size-11 pointer-coarse:size-11",
        "icon-sm": "size-7 rounded-sm [&_svg]:size-3.5 max-sm:size-11 pointer-coarse:size-11",
        pill: "h-12 rounded-full px-6 text-body-md",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : (type ?? "button")}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
