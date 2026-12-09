# Build readiness

## Open questions from the story engine climb (2026-12-06)

For Nate. The engine works either way; these are wording and scope calls the PRD v2 doesn't settle.

1. **`story.headlines` scope.** §7.9's table says a point's headline is flagged when it is "empty or is the default chart title". The engine also flags headlines that only name fields ("Mass by island over time"), using the same classifier as `title.takeaway`, at medium severity. Proposal: widen the §7.9 row to say so.
2. **Grouped bars.** v1 draws a bar chart with a Color field as overlapping bars (no offset). Story style now draws them side by side with labels along the largest group. Proposal: make side-by-side the standard theme too, as a separate change, since it changes v1 output and export fingerprints.
3. **No-focus color.** With no focus and at most five series, story style draws every series in the accent and names them with direct labels. Past five, it falls back to a gray ramp with the legend, and the check flags too many colors. Confirm that the accent, not gray, is the "one color" §7.9 means.


What has to be settled before the first line of app code, after the PRD update of 2026-12-04.

## What the PRD update changed

| Before | Now |
|---|---|
| Local-first, no backend, no accounts | Hosted app with a backend API. Local mode needs no account; server mode uses a personal account, upload, object storage and jobs (§1, §7.1, §9) |
| Analysts first, students as a lens | Students and professionals are both primary. A guided assignment workflow for students (§5) |
| Dashboards P0, story presentation and PDF/HTML export | Dashboards deferred (§7.6). Story is a private outline. The output is chart images: PNG/SVG, batch, clipboard, footer (§7.8) |
| Next.js ruled out | Next.js, Clerk, Supabase, Inngest and Vercel fit again. The server analytical engine is still open |

## 1. PRD gaps: Nate decides

These block building because the PRD names the need but never specifies it. Ranked by how early they bite.

1. **Server-side security is no longer in the PRD.** The old §9 line "treat formulas and imported files as untrusted input; do not execute arbitrary code" was dropped, just as Truefield gained a server that will run user SQL from the §7.3 editor. The rubric keeps it as a blocking defect anyway. Proposal: restore it in §9 and add server data isolation and SQL sandboxing to §13 Risks.
2. **The guided assignment workflow has no requirements.** §5 lists it as a student need, and the §11 release gate depends on it ("a first-time student can move from a sample assignment dataset to a correct chart"). But §7 has no P0 bullets for it. Open questions: is it a wizard, a checklist beside the workbench, or a rubric the student pastes in? Does "explain what a chart encodes" mean templated text from the chart spec (safe) or AI-written text (§9 says AI stays off)?
3. **No server-side data model.** §10 has no user, upload, job, quota or retention entities.
4. **Server limits and costs (§14 Q3).** Max upload size, storage per user, retention period, query-time caps, and whether server mode is free. The `stack-v2` climb will produce cost estimates to decide from.
5. **Local source copy by default? (§14 Q5).** Proposal: ask once per file, defaulting to "keep a local copy" under 500 MB.
6. **Offline PWA conflict.** §7.1 P0 and the §11 release gate require offline reopen of local projects, but §9 calls the PWA optional. Proposal: P0 for local mode only.
7. **Cross-filtering without dashboards.** §7.5 still requires cross-filter "related charts", but with dashboards deferred there's no screen that shows charts side by side. Proposal: worksheet groups show related charts in a compare view.
8. **Sample assignment datasets.** The release gate needs them. Which datasets and assignment prompts? Public datasets with clear licenses (for example Palmer Penguins, or the gapminder subset) fit statistics courses.
9. **Pilot group and browsers (§14 Q1, Q2).** These set the support matrix for the benchmarks.

## 2. Decisions to climb against Codex

| Issue | Status | Depends on |
|---|---|---|
| `stack-v2`: hosted architecture, server engine and host, upload protocol, SQL isolation, local/server parity | Rival running | — |
| `security-model`: RLS, storage paths, signed URLs, SQL sandbox, upload validation, consent, retention and deletion | Not started | stack-v2, gap 1 |
| `data-model`: project, source, step, worksheet, story, export, user, upload, job, quota; one manifest for both modes | Not started | stack-v2, gap 3 |
| `guided-flow`: student assignment path and progressive disclosure for professionals | Not started | gap 2 |
| `chart-export`: PNG/SVG renderer, sizes and scales, transparent background, batch, clipboard, footer/sidecar, stale detection | Not started | stack-v2 |
| `chart-palette`: colorblind-safe categorical, sequential and diverging palettes from DESIGN.md tokens | Not started | — |
| `ui-foundation`: DESIGN.md tokens in Tailwind, restyled shadcn theme, motion presets, app shell. The first UI judge run | Not started | stack-v2 |

## 3. Accounts and access: Nate provisions

None of these exist yet. Nothing has been created or connected.

- GitHub repository (the local repo has no remote and no commits yet).
- Clerk application, with a `supabase` JWT template.
- Supabase project: Postgres plus Storage. Check the plan's maximum upload size; 1 GB+ resumable uploads need a paid plan.
- Inngest app.
- Vercel project.
- Server analytical compute host, once `stack-v2` picks one.
- `.env.example` will list every key; values live in Vercel and `.env.local`, never in the repo.

## 4. Scaffolding with no open decisions (Claude can do now)

- Next.js App Router, TypeScript strict, pnpm with `ignore-scripts=true`, Tailwind, shadcn/ui, Motion, Geist fonts self-hosted.
- DESIGN.md tokens as Tailwind theme variables, and the elevation levels as stacked shadows.
- Vitest and Playwright. Make `hc.mjs shoot` able to use Playwright so the UI judge can see signed-in screens, dialogs and hover states (headless Chrome only captures a URL's first paint).
- CI: typecheck, unit tests, and e2e on the 1 GB fixture as a nightly job.
- Fixtures: `bench/gen-csv.mjs` (done, verified), plus a small lookup table for the §11 join path and one sample assignment dataset.

## 5. Already in place

- PRD, design language and app-specific design rules (`CLAUDE.md`).
- Hill climb harness with engineering and UI/UX judges, both verified live against Codex (`gpt-6.2-sol`).
- A verified 1 GB benchmark fixture with canary rows.
