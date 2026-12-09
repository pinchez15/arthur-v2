import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge Truefield's custom type scale, so `text-body-sm` is a font size, not a color
// (otherwise `cn("text-white", "text-body-sm")` silently drops the color).
const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: ["display-xl", "display-lg", "display-md", "display-sm", "body-lg", "body-md", "body-sm", "caption"] },
    classGroups: { shadow: [{ shadow: ["hairline", "1", "2", "3", "4", "5"] }] },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCount(n: number | bigint): string {
  return new Intl.NumberFormat("en-US").format(n);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
