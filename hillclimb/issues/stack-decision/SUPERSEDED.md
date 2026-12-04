# Superseded on 2026-12-04

The PRD changed after round 2. Arthur is now a hosted app with a backend API, personal accounts, server-side processing, object storage and background jobs (PRD §1, §7.1, §9), so "no backend" no longer holds. Dashboards and story presentations are out of scope.

Continued in `../stack-v2/`. Still valid and carried forward for local mode:
- DuckDB-Wasm in a dedicated worker, Arrow transferables, `selectBundle()` fallback.
- Chart contract: DuckDB computes and Vega-Lite only draws. Box plots use precomputed summaries; scatter is sampled with a visible label.
- Vega under CSP: `actions: false`, a URL-refusing loader, the `ast: true` expression interpreter, bundled styles (round 2 blocking defect 1).
- A local-only SQL policy for the editor (round 2 blocking defect 2), which now matters even more on the server.
- Bounded deep-jump strategy for the grid (round 2 blocking defect 3), still open.
- Fixture `bench/gen-csv.mjs` with canary rows.
