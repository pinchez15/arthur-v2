import Link from "next/link";
import { cn } from "@/lib/utils";

export function Mark({ className }: { className?: string }) {
  // A bar-chart glyph: three ascending bars on a baseline.
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={cn("size-5", className)}>
      <rect x="2" y="11" width="4" height="7" rx="1" fill="currentColor" opacity="0.45" />
      <rect x="8" y="6" width="4" height="12" rx="1" fill="currentColor" opacity="0.7" />
      <rect x="14" y="2" width="4" height="16" rx="1" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-sm text-ink", className)} aria-label="Truefield home">
      <Mark />
      <span className="text-[17px] font-semibold tracking-[-0.4px]">Truefield</span>
    </Link>
  );
}
