import { cn } from "@/lib/utils";
export function Separator({ className, vertical }: { className?: string; vertical?: boolean }) {
  return <div role="separator" className={cn(vertical ? "w-px self-stretch bg-hairline" : "h-px w-full bg-hairline", className)} />;
}
