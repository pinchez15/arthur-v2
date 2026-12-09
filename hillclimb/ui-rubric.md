# Truefield UI/UX rubric

Every screen Truefield ships must score **at least 8/10 on every dimension below**. Codex judges from real screenshots of the running app plus the code. Design source: `docs/DESIGN.md`, an analytical, ink-on-near-white design language. PRD: `docs/PRD.md`.

## Scale

- **10:** Best-in-class. A senior product designer would change nothing.
- **8:** Ship it. Professional, consistent and clear, with only nitpicks left.
- **6:** Works, but looks generic or template-like, or has visible inconsistencies.
- **4 or lower:** Confusing, broken, off-brand or inaccessible.

## Dimensions

| id | dimension | an 8 looks like |
|---|---|---|
| U1 | **Design-system fidelity** | Colors, type, radius, spacing and elevation come from `docs/DESIGN.md` tokens. Ink `#171717` is the only primary action color. Surfaces step through canvas / canvas-soft / canvas-soft-2. Elevation uses stacked shadows plus an inset hairline, never one heavy shadow. No sixth accent color. The mesh gradient appears only at hero scale, such as the landing page or a first-run empty state, never as UI chrome. |
| U2 | **Hierarchy and layout** | One obvious primary action per view. The layout sits on the 4 px grid with consistent gutters. Density suits an analytical workbench: panels, shelves and grids feel engineered, not marketing-spacious. Nothing overflows, clips or overlaps at 1280×800 or 1440×900. |
| U3 | **Typography** | Geist for UI text, Geist Mono only for technical labels (field types, SQL, counts, eyebrows, column headers). Weight 600 at most. Display sizes use negative tracking. Sentence-case headings. Numbers in tables and stats use tabular figures. |
| U4 | **Motion** | Built with the Motion library (`motion/react`). Motion explains state changes: panels entering, a chart morphing between types, a step being added to history. UI transitions take 120–250 ms with no bounce on data. `prefers-reduced-motion` is honored. Nothing animates when it doesn't need to. Judged from code and any recordings, since screenshots show no motion. |
| U5 | **Learnability** | A first-time college student with an assignment knows what to do next without docs (PRD §11 release gate). The guided path is obvious, and advanced controls appear progressively for professionals. Chart suggestions say why. Empty, loading, error, upload-failed and relink states say what happened and what to do. Labels are plain ("Sum of sales by region", not "agg_0"). Sampled vs full-data values and aggregation are always labeled. The app explains what a chart encodes and its caveats, never a conclusion (PRD §4, §8). Local vs server mode is always visible. |
| U6 | **Accessibility** | WCAG 2.2 AA text contrast. Visible focus rings. Full keyboard path for the core flow. Controls have accessible names. Targets are at least 24 px (44 px on touch layouts). Color is never the only carrier of meaning. |
| U7 | **Data presentation** | Charts, on screen and as exported PNG/SVG, have labeled axes with units, a visible aggregation label, honest scales (bars start at zero) and a colorblind-safe palette built from DESIGN.md tokens. No chartjunk. Tables right-align numbers, use mono column headers, and show nulls distinctly. Screens without a chart are scored on their tables, profiles and stats. |
| U8 | **Polish and consistency** | shadcn/ui components are used consistently and restyled to the tokens, not left on shadcn defaults. Hover, active, disabled, focus and selected states all exist and match. Icons come from one set at one stroke weight. Nothing looks unfinished. |

## Blocking defects

Any of these fails the screen, whatever the scores:

- Text that is clipped, overlapping or unreadable, or body text that fails AA contrast.
- A primary task (create project, choose local or server, import, profile, prepare, build a chart, story outline, export chart image) with no visible way forward.
- An upload control that sends data with no consent step showing destination, size and retention, or a screen that hides whether the project is local or server-backed.
- Any sharing, invite, publish or dashboard UI (PRD §4, §7.6, §7.8).
- The mesh gradient used as button, badge or panel chrome; a single heavy drop shadow; weight 700+ type.
- Use of Vercel's name, logo, triangle mark or product copy. Truefield adapts the design language. It does not impersonate the brand.
- A chart with no axis titles or no aggregation label, or a truncated bar axis.

## Acceptance

`accept` needs every dimension on every screen ≥ 8 and zero blocking defects. The climb ranks rounds by their lowest score first, then their mean, so fixing the weakest dimension always counts as progress.
