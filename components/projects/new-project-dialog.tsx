"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { Check, Cloud, GraduationCap, Laptop, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { onRadioKeys, radioTabIndex } from "@/lib/client/radio-keys";

export interface NewProjectInput {
  name: string;
  mode: "local" | "server";
  assignment: boolean;
}

export function NewProjectDialog({
  open,
  onOpenChange,
  onCreate,
  serverAvailable,
  serverReason,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Resolves once the project exists; a rejection keeps the dialog open with the message. */
  onCreate: (p: NewProjectInput) => Promise<void>;
  serverAvailable: boolean;
  serverReason?: string;
}) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"local" | "server">("local");
  const [assignment, setAssignment] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onCreate({ name: name.trim() || "Untitled project", mode, assignment });
      setName("");
    } catch (err) {
      setError(`Truefield couldn\u2019t create the project: ${err instanceof Error ? err.message : String(err)}. Your choices are kept; try again.`);
    } finally {
      setSaving(false);
    }
  };
  const options = [
    { id: "local" as const, icon: Laptop, title: "On this device", body: "Runs in your browser. Nothing is uploaded and no account is needed. Best for files up to about 1 GB.", tag: "Recommended" },
    { id: "server" as const, icon: Cloud, title: "On Truefield's servers", body: "For larger files. Needs a personal account; you'll confirm before any file uploads.", tag: serverAvailable ? undefined : serverReason?.toLowerCase().includes("sign in") ? "Sign in required" : "Unavailable" },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>Projects are private to you. You can export a backup at any time.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="project-name">Name</Label>
            <Input id="project-name" autoFocus placeholder="e.g. STAT 101 — Lab 3" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </div>
          <fieldset className="grid gap-2">
            <legend id="mode-legend" className="mb-1.5 text-body-sm font-medium">Where should your data be processed?</legend>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="mode-legend" onKeyDown={onRadioKeys}>
              {options.map((o) => {
                const disabled = o.id === "server" && !serverAvailable;
                const selected = mode === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={radioTabIndex(selected)}
                    disabled={disabled}
                    onClick={() => setMode(o.id)}
                    className={cn(
                      "relative grid gap-2 rounded-md bg-canvas p-4 text-left shadow-hairline transition-shadow duration-150",
                      selected ? "shadow-[0_0_0_2px_var(--color-ink)]" : "hover:shadow-[0_0_0_1px_var(--color-hairline-strong)]",
                      // Unavailable: a dashed outline and soft fill instead of dimming, so the help text keeps AA contrast.
                      disabled && "cursor-not-allowed bg-canvas-soft shadow-none outline-dashed outline-1 outline-hairline-strong hover:shadow-none",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <o.icon className="size-4" />
                      {selected ? (
                        <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="inline-flex size-5 items-center justify-center rounded-full bg-ink text-white">
                          <Check className="size-3" />
                        </motion.span>
                      ) : (
                        o.tag && <span className="rounded-xs bg-canvas-soft-2 px-1.5 py-0.5 text-caption font-medium text-body shadow-hairline">{o.tag}</span>
                      )}
                    </div>
                    <span className={cn("text-body-sm font-medium", disabled && "text-body")}>{o.title}</span>
                    <span className="text-caption text-body">{o.body}</span>
                  </button>
                );
              })}
            </div>
            {!serverAvailable && serverReason && <p className="text-caption text-body">{serverReason}</p>}
          </fieldset>
          <label className="flex items-start gap-3 rounded-md bg-canvas-soft p-4 shadow-hairline">
            <GraduationCap className="mt-0.5 size-4 shrink-0" />
            <span className="grid flex-1 gap-0.5">
              <span className="text-body-sm font-medium">I&rsquo;m working on an assignment</span>
              <span className="text-caption text-body">Adds a guided checklist: check data, clean, choose a chart, explain it, export.</span>
            </span>
            <Switch checked={assignment} onCheckedChange={setAssignment} aria-label="Assignment mode" />
          </label>
          {error && (
            <p role="alert" className="rounded-sm bg-error-soft px-3 py-2 text-body-sm text-error-deep">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              {saving ? "Creating…" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
