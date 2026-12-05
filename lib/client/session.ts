"use client";
// Who is signed in, and whether server mode is available on this installation.
// Local mode never calls these endpoints' data paths; it works signed out.
import { useEffect } from "react";
import { create } from "zustand";
import type { Project } from "@/lib/model/schema";
import type { ProjectSummary } from "@/lib/store/local";
import { setAccount } from "./account";

interface SessionState {
  loaded: boolean;
  user: { id: string; name: string } | null;
  serverEnabled: boolean;
  authProvider: "clerk" | "dev" | null;
  load(): Promise<void>;
  signIn(): void;
  signOut(): Promise<void>;
  listServerProjects(): Promise<ProjectSummary[]>;
  createServerProject(p: Project): Promise<string>;
  deleteServerProject(id: string): Promise<void>;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  loaded: false,
  user: null,
  serverEnabled: false,
  authProvider: null,
  async load() {
    try {
      const s = await json<{ user: SessionState["user"]; serverEnabled: boolean; authProvider: SessionState["authProvider"] }>(await fetch("/api/session", { cache: "no-store" }));
      set({ ...s, loaded: true });
      if (s.authProvider === "clerk" && s.user) setAccount(true);
    } catch {
      set({ loaded: true, user: null, serverEnabled: false });
    }
  },
  signIn() {
    const next = encodeURIComponent(location.pathname + location.search);
    location.href = get().authProvider === "clerk" ? `/sign-in?redirect_url=${next}` : `/dev/sign-in?next=${next}`;
  },
  async signOut() {
    if (get().authProvider === "clerk") {
      location.href = "/sign-out";
      return;
    }
    await fetch("/api/session", { method: "DELETE" });
    set({ user: null });
  },
  async listServerProjects() {
    const r = await json<{ projects: ProjectSummary[] }>(await fetch("/api/projects", { cache: "no-store" }));
    return r.projects;
  },
  async createServerProject(p) {
    const r = await json<{ id: string }>(await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ manifest: p }) }));
    return r.id;
  },
  async deleteServerProject(id) {
    await json(await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }));
  },
}));

export function useSession() {
  const s = useSessionStore();
  useEffect(() => {
    if (!s.loaded) void s.load();
  }, [s]);
  return s;
}
