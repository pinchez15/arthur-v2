"use client";
import { toast } from "sonner";
import { importLocalFile } from "@/lib/client/import";
import { useWorkspace } from "@/lib/store/workspace";

export const SAMPLES = {
  penguins: {
    file: "/samples/penguins.csv",
    name: "penguins",
    title: "Palmer penguins",
    blurb: "344 penguins from three islands in Antarctica: species, bill and flipper size, body mass, sex. Has real missing values (NA).",
    rows: 344,
    license: "CC0 · Gorman, Williams & Fraser (2014), via the palmerpenguins R package",
    nullValues: ["NA"],
  },
  survey: {
    file: "/samples/course_survey.csv",
    name: "course_survey",
    title: "Course survey (messy)",
    blurb: "A deliberately messy class survey: stray spaces, inconsistent majors, duplicate submissions, currency text and day-first dates.",
    rows: 252,
    license: "Synthetic, generated for Arthur",
    nullValues: ["N/A", "-"],
  },
  majors: {
    file: "/samples/majors.csv",
    name: "majors",
    title: "Majors lookup",
    blurb: "A small lookup table (major → school, department) for practising joins with the course survey.",
    rows: 7,
    license: "Synthetic, generated for Arthur",
    nullValues: [],
  },
} as const;
export type SampleId = keyof typeof SAMPLES;

export async function addSampleDataset(id: string) {
  const s = SAMPLES[id as SampleId];
  if (!s) return;
  const res = await fetch(s.file);
  if (!res.ok) throw new Error("The sample dataset couldn't be loaded.");
  const blob = await res.blob();
  const file = new File([blob], s.file.split("/").pop()!, { type: "text/csv" });
  const { datasetId } = await importLocalFile(file, { format: "csv", header: true, types: {}, nullValues: [...s.nullValues] }, { name: s.name });
  useWorkspace.getState().setView({ kind: "data", datasetId, tab: "profile" });
  toast.success(`Added ${s.title}`);
}
