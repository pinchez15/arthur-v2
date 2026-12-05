"use client";
import { create } from "zustand";
import type { StepOp } from "@/lib/model/schema";

/** A step the user asked to start from elsewhere (e.g. a profile "Fix" button). */
export const usePrepDraft = create<{ draft: { datasetId: string; op: StepOp; column?: string } | null; set(d: { datasetId: string; op: StepOp; column?: string } | null): void }>((set) => ({
  draft: null,
  set: (draft) => set({ draft }),
}));
