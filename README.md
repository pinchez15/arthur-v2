# Truefield

Truefield turns raw data into clear, explainable charts for your own slides, reports and assignments. It is built for statistics and data-visualization students first, and for anyone analyzing business or research data.

- **Local projects** run entirely in your browser (DuckDB-Wasm). No account, nothing uploaded, and they reopen offline.
- **Server projects** are for larger files. You need a personal account and give explicit consent before any upload. Files are stored privately in your account and queried on the server.
- **Workflow:** add data, check it (profiles), clean it with named reversible steps, build charts (Vega-Lite), write the story outline, then export high-resolution PNG or SVG.
- **Honest about what a chart shows:** Truefield explains what each chart encodes and what it can't support. It never writes your conclusions.

`docs/PRD.md` is the source of truth. `docs/DECISIONS.md` records choices made while building, and `docs/DEPLOY.md` explains how it runs.

## Run it

```bash
pnpm install
pnpm dev            # local projects work with no configuration
```

Server mode locally needs Postgres and the variables in `.env.example`. `pnpm setup` starts a local Postgres and migrates it. In development, `TRUEFIELD_DEV_AUTH=1` stands in for Clerk and filesystem storage stands in for Supabase.

## Test

```bash
pnpm test                  # unit and integration
pnpm build && pnpm start --port 3211
pnpm exec playwright test  # end to end, system Chrome
```

## Stack

Next.js (App Router, TypeScript), Tailwind and shadcn/ui, Motion, DuckDB-Wasm in the browser, native DuckDB in Vercel functions on the server, Vega-Lite, Clerk, Supabase Postgres and Storage, and Vercel.
