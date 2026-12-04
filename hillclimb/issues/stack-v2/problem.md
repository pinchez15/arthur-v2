# Hosted architecture with local and server compute paths

## Problem
The PRD now makes Arthur a hosted, solo web app with a backend API, optional personal accounts, secure upload, object storage, background jobs and a server-side analytical worker, alongside a browser-local mode (PRD §1, §7.1, §7.2, §9, §11 step 1). The earlier local-only stack (`../stack-decision/`, superseded) no longer fits. Choose the architecture and name one technology per layer before any code is written.

The open question the studio defaults do not answer: **which server-side analytical engine runs queries over uploaded 1 GB+ files, and where does it run?** Vercel functions have memory, duration and disk limits. Inngest orchestrates jobs but is not compute.

## Constraints
- Studio defaults unless the PRD needs otherwise: pnpm, Next.js App Router, strict TypeScript, Clerk, Supabase Postgres + Storage with RLS by Clerk user id, Inngest, Tailwind, shadcn/ui, Motion, Vercel.
- Local mode (§7.1, §7.2): no account, no upload, DuckDB-Wasm in a Web Worker, reopens offline (installable PWA shell). Carry forward the validated findings in `../stack-decision/SUPERSEDED.md`.
- Server mode (§7.1, §7.2, §9): personal account; consent step showing destination, size and retention before upload; resumable upload of 1 GB+ files; source files kept in object storage and queried by a columnar engine, never loaded into app-database rows; per-project quotas, job limits, retention and deletion; failures never corrupt the project.
- One worksheet / preparation-step definition must run on both paths with the same results (§7.3, §7.5, §10). Saved story points and exported charts must reproduce the same values (§7.7, §7.8, §11).
- Security: user SQL (the §7.3 SQL editor), formulas and files are untrusted. On the server they must not read the filesystem, reach the network, load extensions, see another user's data, or exceed CPU, memory and time limits.
- No collaboration or sharing anywhere (§4).
- Export (§7.8): high-resolution PNG/SVG per chart, several at once, clipboard, optional footer or sidecar.

## Done when
- One named choice per layer (framework, auth, metadata DB, object storage and upload protocol, server engine and its host, job orchestration, query result transport, local engine, charts, export renderer, PWA), each with the PRD section it serves and the studio default it keeps or replaces.
- A concrete isolation design for server-side user SQL, with how it will be tested.
- How one query definition compiles to both engines, and how parity is tested.
- Rough cost per GB-month stored and per query-hour for the server path, so Nate can set limits (§14 Q3).
- A first vertical slice for §11 step 1 with measurable checks for both paths.
