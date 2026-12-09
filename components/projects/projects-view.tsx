"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { FolderOpen, GraduationCap, MoreHorizontal, Plus, Table2, Trash2, Upload, BarChart3, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ModeBadge } from "./mode-badge";
import { NewProjectDialog, type NewProjectInput } from "./new-project-dialog";
import { deleteLocal, listLocal, saveLocal, storageEstimate, type ProjectSummary } from "@/lib/store/local";
import { emptyProject } from "@/lib/model/schema";
import { useSession } from "@/lib/client/session";
import { SAMPLES, type SampleId } from "@/components/workspace/samples";
import { formatBytes } from "@/lib/utils";

function ago(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function ProjectsView() {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);

  const userId = session.user?.id;
  const refresh = useCallback(async () => {
    const local = await listLocal().catch((e: unknown) => {
      console.error(e);
      toast.error("Projects stored in this browser couldn't be read.");
      return [];
    });
    const remote = userId
      ? await session.listServerProjects().catch(() => {
          toast.error("Your server projects couldn't be loaded. Check your connection.");
          return [];
        })
      : [];
    setProjects([...local, ...remote].sort((a, b) => b.updatedAt - a.updatedAt));
    setUsage(await storageEstimate().catch(() => null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const create = useCallback(
    async (input: NewProjectInput, sample?: string) => {
      const p = emptyProject(input.name, input.mode);
      p.assignment.enabled = input.assignment;
      if (input.mode === "server") {
        const id = await session.createServerProject(p);
        router.push(`/p/${id}`);
        return;
      }
      await saveLocal(p);
      router.push(`/p/${p.id}${sample ? `?sample=${sample}` : ""}`);
    },
    [router, session],
  );

  useEffect(() => {
    if (params.get("new") === "1") setOpen(true);
    const sample = params.get("sample");
    if (sample && sample in SAMPLES) {
      // Consume the parameter first, so a reload or Back can't create the project twice.
      history.replaceState(null, "", "/projects");
      const open = () =>
        create({ name: SAMPLES[sample as SampleId].title, mode: "local", assignment: true }, sample).catch((e: unknown) =>
          toast.error(`Couldn\u2019t open the sample: ${e instanceof Error ? e.message : String(e)}`, { action: { label: "Try again", onClick: () => void open() } }),
        );
      void open();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deleting can't be undone, so it always goes through a confirmation that says what is removed.
  const [confirm, setConfirm] = useState<{ p: ProjectSummary; busy: boolean; error: string | null } | null>(null);
  const remove = async (p: ProjectSummary) => {
    setConfirm({ p, busy: true, error: null });
    try {
      if (p.mode === "server") await session.deleteServerProject(p.id);
      else await deleteLocal(p.id);
      setConfirm(null);
      toast(`Deleted \u201c${p.name}\u201d`);
      void refresh();
    } catch (e) {
      setConfirm({ p, busy: false, error: `Truefield couldn\u2019t delete it: ${e instanceof Error ? e.message : String(e)}. Nothing was removed; try again.` });
    }
  };

  const importArchive = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".truefield,.arthur,.zip";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const { importProjectArchive } = await import("@/lib/store/archive");
        const id = await importProjectArchive(f);
        toast.success("Project imported");
        router.push(`/p/${id}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "That file is not an Truefield project backup.");
      }
    };
    input.click();
  };

  return (
    <div className="min-h-dvh bg-canvas-soft">
      <header className="border-b border-hairline bg-canvas">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between px-6">
          <Wordmark />
          <div className="flex items-center gap-2">
            {session.user ? (
              <>
                <span className="text-body-sm text-body">{session.user.name}</span>
                <Button variant="ghost" size="sm" onClick={() => void session.signOut()}>
                  Sign out
                </Button>
              </>
            ) : session.serverEnabled ? (
              <Button variant="ghost" size="sm" onClick={() => session.signIn()}>
                Sign in for server projects
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display-lg">Projects.</h1>
            <p className="mt-1 text-body-sm text-body">Each project keeps your data, cleaning steps, charts and story together.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={importArchive}>
              <Upload /> Import backup
            </Button>
            {/* With no projects, the empty state's pill is the one primary action. */}
            {!!projects?.length && (
              <Button variant="primary" onClick={() => setOpen(true)}>
                <Plus /> New project
              </Button>
            )}
          </div>
        </div>

        {projects === null ? (
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-md bg-canvas shadow-hairline" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <EmptyState onNew={() => setOpen(true)} onSample={() => create({ name: "Palmer penguins", mode: "local", assignment: true }, "penguins")} />
        ) : (
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <AnimatePresence initial={false}>
              {projects.map((p) => (
                <motion.li key={p.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} className="group relative">
                  <Link
                    href={`/p/${p.id}`}
                    className="flex h-full flex-col gap-4 rounded-md bg-canvas p-5 shadow-2 transition-shadow duration-150 hover:shadow-4 focus-visible:shadow-4"
                  >
                    <div className="flex items-start justify-between gap-3 pr-8">
                      <h2 className="line-clamp-2 text-body-md font-medium tracking-[-0.2px]">{p.name}</h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ModeBadge mode={p.mode} compact />
                      {p.assignment && (
                        <span className="inline-flex h-5 items-center gap-1 rounded-full bg-violet-soft/60 px-2 text-caption text-violet-deep">
                          <GraduationCap className="size-3" /> Assignment
                        </span>
                      )}
                    </div>
                    <div className="mt-auto flex items-center justify-between border-t border-hairline pt-3 text-caption text-body">
                      <span className="flex items-center gap-3 font-mono">
                        <span className="inline-flex items-center gap-1" title="Data files">
                          <Table2 className="size-3.5" aria-hidden /> {p.sources} {p.sources === 1 ? "file" : "files"}
                        </span>
                        <span className="inline-flex items-center gap-1" title="Charts">
                          <BarChart3 className="size-3.5" aria-hidden /> {p.worksheets} {p.worksheets === 1 ? "chart" : "charts"}
                        </span>
                      </span>
                      <span>Edited {ago(p.updatedAt)}</span>
                    </div>
                  </Link>
                  <div className="absolute right-3 top-3">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => router.push(`/p/${p.id}`)}>
                          <FolderOpen /> Open
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem destructive onSelect={() => setConfirm({ p, busy: false, error: null })}>
                          <Trash2 /> Delete project
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        {usage && usage.quota > 0 && (
          <p className="mt-8 font-mono text-caption text-body">
            Browser storage: {formatBytes(usage.usage)} used of about {formatBytes(usage.quota)} available to Truefield on this device.
          </p>
        )}
      </main>
      <Dialog open={!!confirm} onOpenChange={(o) => !o && !confirm?.busy && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{confirm?.p.name}&rdquo;?</DialogTitle>
            <DialogDescription>
              {confirm?.p.mode === "server"
                ? "Its charts, story and cleaning steps are removed, and its files are deleted from Truefield\u2019s servers. This can\u2019t be undone."
                : "Its data, charts, story and cleaning steps are removed from this browser. This can\u2019t be undone. Your original files on your computer aren\u2019t touched."}{" "}
              Export a backup first if you might need it again.
            </DialogDescription>
          </DialogHeader>
          {confirm?.error && (
            <p role="alert" className="rounded-sm bg-error-soft px-3 py-2 text-body-sm text-error-deep">
              {confirm.error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" disabled={confirm?.busy} onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={confirm?.busy} onClick={() => confirm && void remove(confirm.p)}>
              {confirm?.busy ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <NewProjectDialog
        open={open}
        onOpenChange={setOpen}
        onCreate={async (i) => {
          await create(i);
          setOpen(false);
        }}
        serverAvailable={!!session.user}
        serverReason={session.serverEnabled ? "Sign in to create server projects." : "Server processing isn't set up on this installation yet."}
      />
    </div>
  );
}

function EmptyState({ onNew, onSample }: { onNew: () => void; onSample: () => unknown }) {
  const [starting, setStarting] = useState(false);
  return (
    <div className="hairline-over mt-8 overflow-hidden rounded-lg bg-canvas px-6 py-16 text-center shadow-2" aria-busy={starting}>
      <div aria-hidden className="mesh pointer-events-none absolute inset-x-0 -top-40 h-80 opacity-70" />
      <div className="relative mx-auto max-w-md">
        <h2 className="text-display-md">Start your first project.</h2>
        <p className="mt-2 text-body-md text-body">Bring a CSV, Excel, Parquet or JSON file, or practice on a real dataset of 344 penguins from Antarctica.</p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Button variant="primary" size="pill" onClick={onNew}>
            <Plus /> New project
          </Button>
          <Button variant="secondary" size="pill" disabled={starting} onClick={() => (setStarting(true), Promise.resolve(onSample()).catch((e: unknown) => toast.error(`Couldn’t open the sample: ${e instanceof Error ? e.message : String(e)}. Try again.`)).finally(() => setStarting(false)))}>
            {starting ? <Loader2 className="animate-spin" /> : null}
            {starting ? "Opening the penguins…" : "Try the penguins dataset"}
          </Button>
        </div>
      </div>
    </div>
  );
}
