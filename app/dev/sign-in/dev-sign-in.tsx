"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DevSignIn() {
  const params = useSearchParams();
  const [name, setName] = useState("Dev student");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next = params.get("next") ?? "/projects";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    if (res.ok) location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/projects";
    else {
      setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Sign-in failed.");
      setBusy(false);
    }
  };
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas-soft px-6">
      <form onSubmit={submit} className="grid w-full max-w-[380px] gap-5 rounded-lg bg-canvas p-8 shadow-4">
        <Wordmark />
        <div>
          <h1 className="text-display-sm">Development sign-in</h1>
          <p className="mt-1 text-body-sm text-body">This installation has no account service. Pick a name to act as a test user. This page doesn&rsquo;t exist in production.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dev-name">Name</Label>
          <Input id="dev-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoFocus />
        </div>
        {error && <p className="text-body-sm text-error-deep" role="alert">{error}</p>}
        <Button type="submit" disabled={busy || !name.trim()}>
          Continue
        </Button>
      </form>
    </main>
  );
}
