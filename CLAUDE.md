# Arthur

Arthur is a hosted, solo data visualization and storytelling web app. It has two primary audiences: college students completing statistics and data-visualization assignments, and professionals analyzing business or research data. The main output is high-quality chart images for the user's own slides and documents.

## Source of truth

`docs/PRD.md` decides everything. When a default (studio stack, a library habit, a reviewer's opinion) conflicts with the PRD, the PRD wins. Open gaps in the PRD are tracked in `docs/BUILD-READINESS.md`. Ask Nate rather than inventing scope.

Key PRD constraints:

- **Solo only.** No sharing, invitations, comments, public URLs, dashboards or story presentations (§4, §7.1, §7.6, §7.8).
- **Two compute paths** (§7.1, §9). Local mode runs DuckDB-Wasm in a Web Worker, needs no account, never uploads and reopens offline. Server mode needs a personal account and explicit consent that shows the destination, size and retention before upload. It is backed by object storage and a server-side analytical worker. The active mode is always visible.
- **Source files are never mutated.** Every transform is a named, reversible step (§7.3).
- **Students are first-class.** The product explains what a chart encodes and what it can't support, and it never writes conclusions or assignment answers for the student (§4, §5, §8).
- **Build order** follows §11: hosted app, auth and project API, local mode, upload, server jobs, profiling and grid first; then prep; then worksheets and charts; then the story outline; then chart export.

## Stack

The CappaWork defaults apply again now that Arthur has a backend: pnpm (`ignore-scripts=true`), Next.js App Router with strict TypeScript, Clerk, Supabase Postgres and Storage (RLS scoped to the Clerk user id), Tailwind, shadcn/ui and Vercel. Arthur adds Motion (`motion/react`), DuckDB-Wasm for local mode and Vega-Lite for charts. Server-mode parsing and SQL run in Vercel functions on native DuckDB over Supabase signed links (D31 in `docs/DECISIONS.md`); deploy notes are in `docs/DEPLOY.md`.

## Design

`docs/DESIGN.md` is the design language: analytical, ink on near-white, Geist and Geist Mono, hairlines and stacked shadows. It describes a marketing site, so Arthur applies it with these rules:

- In-app controls use the 6 px radius and small button sizes. Pill CTAs only on the landing page and first-run empty states.
- `mute` `#888888` fails AA for small text. Never use it for text under 18 px; secondary text is `body` `#4d4d4d`.
- Geist Mono only for technical labels (field types, SQL, counts, column headers). Tabular numerals in tables. Weight 600 max.
- Mesh gradient only on the landing hero and first-run empty state.
- Fonts are self-hosted (Geist via `next/font` or `@fontsource-variable`). No font or icon CDNs, because local mode must work offline.
- Do not use Vercel's name, logo or mark. Arthur adapts the language; it does not impersonate the brand.

**UI bar:** every screen must score at least 8/10 on all eight dimensions of `hillclimb/ui-rubric.md`, judged by Codex from screenshots and code:

```bash
node hillclimb/hc.mjs shoot <slug> <round> <screen>=<url> <screen>=<url>@1280x800
node hillclimb/hc.mjs ui <slug> [round]
```

## Hill climb (mandatory)

When you hit an issue, climb it against Codex before landing it. See `hillclimb/README.md`.

```bash
node hillclimb/hc.mjs new <slug> "<title>"
node hillclimb/hc.mjs rival <slug>
# write hillclimb/issues/<slug>/candidate-1.md
node hillclimb/hc.mjs judge <slug>
```

Exit 0 is accept. Exit 10 means revise and judge again. Exit 20 means stop: ship the best round only if it has no blocking defect, otherwise ask Nate.
