"use client";
import * as React from "react";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";

// The dialog's open state, so the content can animate out with Motion before it unmounts.
const OpenContext = React.createContext(false);

export function Dialog({ open: openProp, defaultOpen, onOpenChange, ...props }: React.ComponentProps<typeof D.Root>) {
  const [inner, setInner] = React.useState(defaultOpen ?? false);
  const open = openProp ?? inner;
  return (
    <OpenContext.Provider value={open}>
      <D.Root
        open={open}
        onOpenChange={(o) => {
          if (openProp === undefined) setInner(o);
          onOpenChange?.(o);
        }}
        {...props}
      />
    </OpenContext.Provider>
  );
}
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  className,
  children,
  hideClose,
  ...props
}: React.ComponentProps<typeof D.Content> & { hideClose?: boolean }) {
  const open = React.useContext(OpenContext);
  return (
    <AnimatePresence>
      {open && (
        <D.Portal forceMount>
          <D.Overlay asChild forceMount>
            <motion.div
              className="fixed inset-0 z-50 bg-ink/20 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.15, ease: "easeOut" } }}
              exit={{ opacity: 0, transition: { duration: 0.12, ease: "easeIn" } }}
            />
          </D.Overlay>
          <D.Content asChild forceMount {...props}>
            <motion.div
              className={cn(
                "fixed left-1/2 top-1/2 z-50 grid w-[calc(100vw-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg bg-canvas p-6 shadow-5 outline-none",
                className,
              )}
              initial={{ opacity: 0, scale: 0.97, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: [0.25, 1, 0.5, 1] } }}
              exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12, ease: "easeIn" } }}
            >
              {children}
              {!hideClose && (
                <D.Close
                  className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-sm text-body hover:bg-canvas-soft-2 hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--color-link)] max-sm:size-11 pointer-coarse:size-11"
                  aria-label="Close"
                >
                  <X className="size-4" />
                </D.Close>
              )}
            </motion.div>
          </D.Content>
        </D.Portal>
      )}
    </AnimatePresence>
  );
}
export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1.5 pr-8", className)} {...props} />;
}
export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end", className)} {...props} />;
}
export function DialogTitle({ className, ...props }: React.ComponentProps<typeof D.Title>) {
  return <D.Title className={cn("text-display-sm", className)} {...props} />;
}
export function DialogDescription({ className, ...props }: React.ComponentProps<typeof D.Description>) {
  return <D.Description className={cn("text-body-sm text-body", className)} {...props} />;
}
