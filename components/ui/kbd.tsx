import { cn } from "@/lib/utils";
export function Kbd({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <kbd className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] bg-canvas px-1 font-mono text-[11px] text-body shadow-hairline", className)}>
      {children}
    </kbd>
  );
}
