// Project list entries, shared by the local store and the server API.
import type { Project } from "./schema";

export interface ProjectSummary {
  id: string;
  name: string;
  mode: "local" | "server";
  updatedAt: number;
  createdAt: number;
  sources: number;
  worksheets: number;
  assignment: boolean;
}

export function summarize(p: Project): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    mode: p.mode,
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
    sources: p.sources.length,
    worksheets: p.worksheets.length,
    assignment: p.assignment.enabled,
  };
}
