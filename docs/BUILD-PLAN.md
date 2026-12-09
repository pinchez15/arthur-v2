# Build plan

The working plan for building Truefield unsupervised. Update the checkboxes as work lands; this file is how a fresh session resumes. Decisions taken without Nate are in `docs/DECISIONS.md`.

## Ground rules

- PRD (`docs/PRD.md`) decides. Gaps get a logged decision in `DECISIONS.md`, never silent scope.
- Every issue goes through the hill climb (`hillclimb/README.md`). Every screen goes through the UI judge to ≥ 8 on all eight dimensions.
- Tests ship with the change: Vitest for logic, Playwright for flows. `pnpm typecheck && pnpm test` must pass before each commit.
- Commit locally at each green milestone. No remote exists, so nothing is pushed.
- Production adapters (Clerk, Supabase Storage, Fly worker) are written but can only be verified once Nate adds keys. Dev adapters are fully tested.

## Milestones (PRD §11 order)

### M0 Foundation
- [ ] Next.js 16 app, TS strict, Tailwind 4 with DESIGN.md tokens, self-hosted Geist, shadcn/ui primitives restyled, Motion presets
- [ ] App shell, landing page, project list
- [ ] Vitest + Playwright configured; `hc.mjs shoot` via Playwright for app states
- [ ] UI judge ≥ 8: landing, project list, empty states

### M1 Local engine
- [ ] DuckDB-Wasm worker + typed protocol, OPFS-backed database, `selectBundle` fallback
- [ ] Import CSV/TSV/Parquet/JSON/XLSX with preview, delimiter/header/type overrides
- [ ] Project store (IndexedDB manifest, Zod, versioned) + autosave status
- [ ] Profile (exact and approximate labeled), virtualized grid with rowid paging and sorted paging
- [ ] SQL shape check + lockdown in the browser
- [ ] UI judge: import, preview, profile, grid

### M2 Server mode
- [ ] Postgres migrations + RLS with `auth.jwt()` shim; DevAuth + Clerk adapter
- [ ] Projects API with optimistic concurrency
- [ ] Consent dialog, resumable multipart upload (dev fs storage + S3/Supabase adapter)
- [ ] Job queue + worker service: ingest to `.duckdb`, sandboxed query execution, limits
- [ ] Quotas, retention, deletion
- [ ] Parity suite: native vs Wasm
- [ ] UI judge: mode chooser, consent, upload progress, sign-in

### M3 Preparation
- [ ] Step model + SQL compiler: rename, type, trim, case, replace, fill nulls, split, combine, filter, remove columns, exact dedupe
- [ ] Undo/redo, audit trail, before/after counts
- [ ] Fuzzy duplicate review (clusters, method, threshold, approve/reject/edit)
- [ ] Join/union with expansion preview and match rate
- [ ] SQL editor (inspect generated SQL, author queries)
- [ ] UI judge: prep panel, dedupe review, join builder, SQL editor

### M4 Visual analysis
- [ ] Field browser, shelves (drag and click)
- [ ] Chart compiler for the 10 types, recommendation with reasons, formatting
- [ ] Filters (categorical, range, date, top-N), calculated fields (own grammar)
- [ ] Worksheets: duplicate, rename, group, reorder; compare view with cross-filter
- [ ] Inspect underlying records
- [ ] UI judge: worksheet builder, each chart type, compare view

### M5 Story outline
- [ ] Ordered points linked to worksheet states, notes, caveats, labels; open the linked chart
- [ ] UI judge: story outline

### M6 Export and portability
- [ ] PNG/SVG hi-res, sizes, background, batch, clipboard, footer/sidecar, stale flag
- [ ] CSV/Parquet export of tables
- [ ] Project export/import ZIP; PWA offline reopen for local projects
- [ ] UI judge: export dialog

### M7 Guided student path
- [ ] Assignment mode: guided steps, chart suggestions with reasons, encoding explanations from the spec
- [ ] Sample assignment datasets
- [ ] UI judge: guided flow end to end

### M8 Release gates (PRD §11)
- [ ] E2E: student path, professional path (two files, join, clean, views, story, export)
- [ ] 1 GB benchmark, offline, privacy trace, RLS, sandbox suites green
- [ ] Final UI judge pass over every screen
