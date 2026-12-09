"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Cloud, Loader2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useWorkspace } from "@/lib/store/workspace";
import { abortUpload, completeUpload, planUpload, sendParts, startUpload, waitForJob, type UploadPlan } from "@/lib/client/upload";
import { loadServerProject } from "@/lib/client/server";
import { formatBytes } from "@/lib/utils";
import type { ReviewedFile } from "./add-data-view";

type Phase = { kind: "planning" } | { kind: "consent"; file: File; destination: string; retentionDays: number; quotaLeft: number; maxBytes: number; resuming: boolean } | { kind: "uploading"; file: File; plan: UploadPlan; sent: number } | { kind: "processing"; file: File; status: string };

/** Consent, upload and server processing for a file the student has already previewed and configured. */
export function ServerUpload({ reviewed, onBack }: { reviewed: ReviewedFile; onBack: () => void }) {
  const project = useWorkspace((s) => s.project)!;
  const setProject = useWorkspace((s) => s.setProject);
  const setView = useWorkspace((s) => s.setView);
  const bumpData = useWorkspace((s) => s.bumpData);
  const [phase, setPhase] = useState<Phase>({ kind: "planning" });
  const [agreed, setAgreed] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    let cancelled = false;
    planUpload(project.id, reviewed.file).then(
      (p) => !cancelled && (setAgreed(false), setPhase({ kind: "consent", file: reviewed.file, ...p })),
      (e) => {
        if (cancelled) return;
        toast.error(e instanceof Error ? e.message : String(e));
        onBack();
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewed]);

  const upload = async () => {
    if (phase.kind !== "consent") return;
    const { file } = phase;
    abort.current = new AbortController();
    let plan: UploadPlan | null = null;
    try {
      plan = await startUpload(project.id, file, { destination: phase.destination, size: file.size, retentionDays: phase.retentionDays, fileName: file.name, acceptedAt: Date.now() }, reviewed.options, reviewed.name);
      const p = plan;
      setPhase({ kind: "uploading", file, plan: p, sent: 0 });
      await sendParts(p, file, (sent) => setPhase({ kind: "uploading", file, plan: p, sent }), abort.current.signal);
      const { jobId } = await completeUpload(p.uploadId);
      setPhase({ kind: "processing", file, status: "Queued" });
      const s = await waitForJob(jobId, (st) => setPhase({ kind: "processing", file, status: st.status === "running" ? "Reading and indexing" : "Queued" }), abort.current.signal);
      if (s.status !== "done") throw new Error(s.error ?? "Processing failed.");
      const fresh = await loadServerProject(project.id);
      if (fresh) setProject(fresh.project);
      bumpData();
      const ds = fresh?.project.datasets.find((d) => d.base.kind === "source" && d.base.sourceId === p.sourceId);
      if (ds) setView({ kind: "data", datasetId: ds.id, tab: "profile" });
    } catch (e) {
      if (abort.current?.signal.aborted) {
        if (plan) await abortUpload(plan.uploadId).catch(() => {});
        toast("Upload cancelled. Nothing was kept.");
      } else toast.error(e instanceof Error ? e.message : String(e), { duration: 10000 });
      onBack();
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[640px] px-8 py-10">
        <p className="eyebrow">Add data · Server project</p>
        <h1 className="mt-2 text-display-lg">Confirm the upload.</h1>
        <p className="mt-2 text-body-sm text-body">Nothing is sent until you review where it goes and confirm.</p>

        {phase.kind === "planning" && (
          <p className="mt-8 flex items-center gap-2 text-body-sm text-body" role="status">
            <Loader2 className="size-4 animate-spin" /> Checking your space and limits…
          </p>
        )}

        {phase.kind === "consent" && (
          <motion.section initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-8 rounded-lg bg-canvas shadow-4" aria-labelledby="consent-title">
            <div className="border-b border-hairline px-6 py-4">
              <h2 id="consent-title" className="flex items-center gap-2 text-body-md font-medium">
                <ShieldCheck className="size-4" /> Before you upload
              </h2>
            </div>
            <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-3 px-6 py-5 text-body-sm">
              <dt className="text-body">File</dt>
              <dd className="font-mono text-caption leading-5 text-ink">{phase.file.name}</dd>
              <dt className="text-body">Size</dt>
              <dd className="font-mono text-caption leading-5 text-ink">{formatBytes(phase.file.size)}</dd>
              <dt className="text-body">Goes to</dt>
              <dd className="text-ink">{phase.destination}</dd>
              <dt className="text-body">Kept for</dt>
              <dd className="text-ink">{phase.retentionDays} days after you last open this project, or until you delete it</dd>
              <dt className="text-body">Who can see it</dt>
              <dd className="text-ink">Only you. Truefield has no sharing.</dd>
              <dt className="text-body">Space it uses</dt>
              <dd className="text-ink">
                About <span className="tabular font-mono text-caption">{formatBytes(phase.file.size * 2)}</span>: the file plus the processed copy Truefield queries.{" "}
                {phase.resuming ? (
                  "Already set aside: this continues the upload you started."
                ) : (
                  <>
                    <span className="tabular font-mono text-caption">{formatBytes(phase.quotaLeft)}</span> left.
                  </>
                )}
              </dd>
            </dl>
            {(!phase.resuming && phase.file.size * 2 > phase.quotaLeft) || phase.file.size > phase.maxBytes ? (
              <p className="mx-6 mb-5 rounded-md bg-error-soft/50 p-3 text-body-sm text-error-deep">
                {phase.file.size > phase.maxBytes ? "This file is larger than server projects accept." : "This file and its processed copy need more than your remaining space."} Delete an older server project or use a local project.
              </p>
            ) : (
              <label className="mx-6 mb-5 flex items-start gap-3 rounded-md bg-canvas-soft p-3 text-body-sm shadow-hairline">
                <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" />
                I understand this file will be stored on Truefield&rsquo;s servers as described above.
              </label>
            )}
            <div className="flex justify-end gap-2 border-t border-hairline px-6 py-4">
              <Button variant="ghost" onClick={onBack}>
                Back to the preview
              </Button>
              <Button variant="primary" disabled={!agreed} onClick={upload}>
                <Cloud /> {phase.resuming ? "Resume upload" : `Upload ${formatBytes(phase.file.size)}`}
              </Button>
            </div>
          </motion.section>
        )}

        {(phase.kind === "uploading" || phase.kind === "processing") && (
          <section className="mt-8 rounded-lg bg-canvas p-6 shadow-4" aria-live="polite">
            <div className="flex items-center justify-between">
              <p className="text-body-sm font-medium">
                {phase.kind === "uploading"
                  ? phase.plan.partsDone?.length
                    ? `Resuming: ${phase.plan.partsDone.length} of ${phase.plan.partsTotal} parts were already uploaded`
                    : "Uploading"
                  : `Processing · ${phase.status}`}
              </p>
              <Button variant="ghost" size="sm" onClick={() => abort.current?.abort()}>
                <X /> Cancel
              </Button>
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-canvas-soft-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={phase.kind === "uploading" ? Math.round((phase.sent / phase.file.size) * 100) : undefined}>
              {phase.kind === "uploading" ? (
                <motion.div className="h-full bg-link" animate={{ width: `${(phase.sent / phase.file.size) * 100}%` }} />
              ) : (
                reduceMotion ? <div className="h-full w-full bg-link/40" /> : <motion.div className="h-full w-1/3 bg-link" animate={{ x: ["-100%", "300%"] }} transition={{ repeat: Infinity, duration: 1.2 }} />
              )}
            </div>
            <p className="mt-2 flex items-center gap-2 font-mono text-caption text-body">
              {phase.kind === "uploading" ? (
                `${formatBytes(phase.sent)} of ${formatBytes(phase.file.size)}`
              ) : (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Reading columns and counting rows on the server
                </>
              )}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
