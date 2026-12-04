# Choose the MVP web stack for Arthur

## Problem
The repo is empty. We need a frontend stack, app framework, build tool, query engine, chart library, state/persistence approach and test setup before writing code. The studio's usual defaults are pnpm, Next.js App Router, TypeScript, Clerk, Supabase, Inngest, Tailwind, shadcn/ui and Vercel. Several of those assume a server and accounts, which may conflict with the PRD.

## Constraints
- PRD §1, §7.1, §9: local-first, no data upload, no account required, installable PWA that reopens offline, no data-processing backend.
- PRD §7.2, §9: DuckDB-Wasm in a Web Worker is the lead candidate; Arrow for result exchange; 1 GB CSV target without freezing the UI.
- PRD §7.5, §9: chart specs independent of the UI framework so exports stay stable; bar, stacked bar, line, area, scatter, histogram, box plot, heatmap, map, table.
- PRD §7.1, §9: persistence in browser-managed storage (OPFS / IndexedDB), versioned manifest, ZIP export/import.
- PRD §11: build order starts with persistence, import, worker query engine, profiling, virtualized grid.
- Keep the studio defaults (pnpm, TypeScript, Tailwind, shadcn/ui) where they do not conflict with the PRD.

## Done when
- One named choice per layer, each with the PRD section it serves and the studio default it keeps or drops, with the reason.
- A first vertical slice is defined that proves the riskiest layer (worker + DuckDB-Wasm + large CSV) with a measurable check.
