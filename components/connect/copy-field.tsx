"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A read-only value with a copy button: the connector URL or a command. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-sm bg-canvas p-1.5 pl-3 shadow-hairline">
      <code className="min-w-0 flex-1 truncate font-mono text-body-sm text-ink" aria-label={label}>
        {value}
      </code>
      <Button type="button" variant="secondary" size="sm" onClick={copy} aria-label={copied ? `${label} copied` : `Copy ${label}`}>
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
