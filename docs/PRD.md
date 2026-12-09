# Product Requirements Document: Truefield

**Status:** v2, 2026-12-06. Replaces the v1 "Data Storytelling Studio" PRD of 2026-12-04. What changed and why is in §17.
**Product type:** Browser-based data storytelling app, plus a chart engine that agents can call.
**Audiences:** students in data courses, professionals who present data to others, and the AI agents those people already use.

## 1. Product summary

Truefield turns data into a story an audience can act on. It is not a spreadsheet and not a dashboard tool. Its core is the **story method engine**: a deterministic set of design and narrative rules, drawn from the storytelling-with-data method popularised by Cole Nussbaumer Knaflic, that every Truefield chart passes through.

The person or the agent decides the **content**: who the audience is, what they need to know or do, the one-sentence main point, and which comparison matters. Truefield decides the **design**, the same way every time: gray by default with one accent on what matters, labels on the data instead of legends, no gridlines or borders that carry no information, sorted bars, and a headline that states the takeaway. A **story check** scores each chart and each story against those rules and explains every finding in plain language.

The same engine serves three ways of working:

1. **Learners** build charts by hand in the browser app. In a class, a teacher can turn on **human-only mode** for an assignment, so the work shows the student's own judgment.
2. **Professionals** use the browser app, or have their own AI call Truefield, to get presentation-ready charts with consistent quality and, on a team, a consistent brand.
3. **Agents** (Claude, ChatGPT and others) call Truefield through an MCP server: they send data plus the content decisions, and Truefield returns a chart that already follows the rules, with its story-check score.

The core promise: **the same data, the same main point, a chart that makes the point every time, whoever or whatever made it.**

## 2. Problem

- **AI makes average charts.** General models learned from the charts on the internet, and most of those are cluttered, rainbow-colored and titled with field names. Asking an AI to "make a chart" reproduces that average. It also varies run to run, so quality isn't repeatable.
- **People don't know the method.** Most users have never been taught how to pick a chart for a point, remove clutter, or direct attention. Tools hand them every option and no judgment.
- **Existing tools are priced and packaged for enterprises.** Tableau Creator is about $75 per user per month, billed annually, and needs a desktop install. Power BI Pro is about $14 per user per month on an annual plan. Students who are phone-literate but not computer-literate struggle to install desktop software at all.
- **Teachers can't tell whose judgment they are grading.** Once agents can drive software the way a person does, a submitted chart no longer shows that the student can do the work.
- **Charts lose their trail.** One-off charts in spreadsheets lose the cleaning steps and the link back to the data. (This v1 problem still applies, and the v1 preparation workflow in §7.3 addresses it.)

## 3. Product goals

1. Every chart Truefield outputs follows the story method by default; the user has to opt out, not opt in (§7.9).
2. Every chart and story gets a story check: a score and plain-language findings that teach the principle behind each rule (§7.9).
3. Content stays with the author. Truefield never writes the main point, the takeaway or a conclusion for a learner, and labels anything it suggests as a suggestion (§4, §8).
4. Agents get the same engine through a stable, documented interface (§7.10).
5. Teachers can assign a dataset, an objective and a deliverable, and choose per assignment whether agents may be used (§7.11).
6. Users can start free in a browser with nothing to install, then move to a paid plan billed monthly (§7.12).
7. Keep the v1 strengths: local-first privacy, reversible preparation, and a traceable link from chart to source (§7.1 to §7.8).

## 4. Non-goals

- A spreadsheet, a general BI platform, or a dashboard or live-monitoring product.
- Matching every chart type or connector of mature BI products. Truefield ships a focused set of charts the method supports.
- Real-time co-editing, comments or shared workspaces. Projects stay single-author. (Team plans share a brand kit and billing, not projects; §7.12.)
- A learning management system or gradebook. Classroom features are assignment packages and an authenticity record, nothing more.
- Generating conclusions, main points, takeaway headlines or assignment answers for a learner. Truefield critiques form and asks questions; the author supplies the content.
- Presenting a recommendation, a story check or a narrative prompt as a statistical or causal claim.
- Guaranteeing that no AI was used in human-only mode. §7.11 raises the cost of using an agent and records evidence; it does not promise detection.
- Using the "Storytelling with Data" name or brand. Truefield applies published principles under its own name.

## 5. Users and primary jobs

### Learner (student in a data or statistics course)

**Job:** "Help me turn this dataset into a chart and a short story that makes a point, show me what's wrong with my draft, and let me prove I did it."

**Needs:** a guided path, a story check that teaches, chart suggestions with reasons, plain-language explanations of encodings and limits, and exports for submission. In human-only mode, nothing writes their content.

### Teacher

**Job:** "Let me assign a dataset, an objective and a deliverable, decide whether AI is allowed, and see whose judgment I'm grading."

**Needs:** an assignment package, an AI toggle per assignment, per-student data variants, and an authenticity record per submission (§7.11).

### Professional (consultant, analyst, operator, researcher)

**Job:** "Get me from data to a chart that makes my point and looks consistent in every deck, whether I build it or my AI does."

**Needs:** fast import and cleaning (v1), story style by default, a brand kit, slide-ready exports, and Truefield available inside the AI they already use.

### Agent (operated by a professional or, where allowed, a learner)

**Job:** "Given rows and the author's content decisions, return a chart that follows the method and tell me what to fix."

**Needs:** a small, validated interface (§7.10), deterministic output, machine-readable findings, and clear errors.

## 6. Core user journey

1. **Brief.** State who the audience is, what they need to know or do, and the main point in one sentence (§7.9). Truefield asks; it never fills these in.
2. **Add data.** Import files locally or to a private server project (§7.1, §7.2). Sources are never changed.
3. **Profile and prepare.** Inspect, clean and combine with named, reversible steps (§7.3, §7.4).
4. **Explore.** Build charts by drag-and-drop with recommendations that give reasons (§7.5).
5. **Focus.** Mark the value or series that carries the point. Story style grays everything else, labels directly and clears clutter (§7.9).
6. **Check.** Read the story check for the chart and the story. Fix what it flags (§7.9).
7. **Tell the story.** Order story points; each headline states a takeaway. Reading the headlines in order should tell the story (§7.7, §7.9).
8. **Use it.** Export charts for slides (§7.8). On a paid plan, apply the team brand kit (§7.12).

An agent follows the same sequence through §7.10: the brief and focus arrive as parameters, and the story check comes back with the chart.

## 7. Functional requirements

### 7.1 Projects and compute mode

**P0**

- Create, open, duplicate, rename, export and import a project from the browser UI.
- A project belongs to one author. No invitations, shared workspaces, comments or co-editing.
- Let the user select local browser processing or server-side processing. Explain whether source data will leave the device before upload. Local-only projects should not require an account; server-backed projects use a personal account.
- Save project structure, source definitions, transformation steps, worksheets, story brief, story outline and calculated fields.
- In local mode, persist project state in browser storage where available and offer project backup/export. Detect unavailable or revoked file access and provide a relink/re-import flow.
- In server mode, save the project and dataset to the user's private account; provide explicit deletion and data-retention controls.
- Show save status and whether each project is local or server-backed.
- Cache the application shell as an installable PWA so local projects may reopen offline after first load, subject to browser storage limits.

**P1**

- Optional encrypted project archive and password-protected chart exports.
- Personal project notes, last updated date, and source inventory.

### 7.2 Import and scale

**P0**

- Support CSV/TSV, XLSX, Parquet, and JSON import using the browser file picker or drag-and-drop. Local mode must never upload files; server mode must show the upload destination, size, and retention policy before transfer.
- Import multiple files as separate tables; append compatible files as a union.
- Preview a representative sample, delimiter, encoding, header row, and inferred types before import.
- Let the user override type inference and select a date locale.
- Show import progress, estimated size where possible, and actionable errors.
- Query large files without requiring all rows to be displayed in the grid. Run import and analytics in a Web Worker so long queries do not block the interface.
- Show row count and field count; estimate local storage needs or server usage; warn before operations that may use substantial memory or disk. Handle browser quota errors or server job failures without corrupting the project.
- Support user-selected local files with browser-local processing and uploaded files with server-side processing. Keep query results and transformation steps attached to the project.

**Performance target:** a 1 GB CSV on a modern laptop without freezing the interface or holding a full in-memory copy in the UI. Larger files are best-effort in the browser; server processing is the explicit alternative.

### 7.3 Data profiling and preparation

**P0**

- Display per-column type, null count/rate, distinct count, min/max for numeric/date fields, and a frequency preview for categorical fields.
- Provide a data grid with sort, search, filter, and column hide/reorder controls. Grid must virtualize rows and avoid loading entire large tables into the UI.
- Preserve source files. All edits create named transformation steps or derived tables.
- Provide reversible operations: rename field, change type, trim whitespace, case normalization, replace values, fill nulls with a specified value, split column, combine columns, filter rows, remove columns, and remove exact duplicate rows.
- For exact deduplication, let users choose key fields and preview counts before applying; support "keep first," "keep last," or aggregate selected fields only where unambiguous.
- Provide fuzzy duplicate review for selected text fields: show candidate clusters, similarity method/threshold, and values side by side. Never silently merge records. Let the user approve, reject, or edit each proposed cluster.
- Let the user undo/redo preparation steps and inspect a before/after row-count summary.
- Keep an audit trail of operation name, parameters, affected row count, timestamp, and whether the step is reversible.
- Include a SQL editor for users who want to author a query; generated operations should remain inspectable as SQL or equivalent documented steps.

**P1**

- Saved cleaning recipes that can be applied to new files with matching schemas.
- A guided type and date parsing correction view.
- OpenRefine round trip for difficult clustering and reconciliation, recorded as a new source version.

### 7.4 Combining data

**P0**

- Join tables on one or more fields using inner, left, right, and full joins.
- Union tables with compatible columns, showing unmatched columns and type conflicts.
- Preview expected join expansion and duplicate key counts before executing.
- Provide a left-join match-rate summary and a sample of unmatched records.
- Allow users to rename fields to resolve collisions.
- Save joins/unions as named data-source steps in the project.

### 7.5 Visual analysis

**P0**

- A field browser organized into dimensions, measures, and date fields, with search.
- Drag-and-drop or click-to-build chart workflow.
- Support bar, stacked bar, line, area, scatter, histogram, box plot, heatmap, map, and table/crosstab views. No pie, donut or 3D charts.
- Automatically recommend a reasonable default chart from selected fields with a reason; always let the user change it.
- Configure axes, labels, titles, colors, sorting, aggregation, number/date formatting, and null handling.
- Support filters for categorical, numeric range, date range, and top-N values.
- Show an explicit aggregation label when measures are summarized.
- Support calculated fields with basic arithmetic, conditionals, date parts, string cleanup, and common aggregate functions.
- Allow a user to duplicate, rename, group, and reorder worksheets.
- Let users inspect underlying records for a selected mark, with row limits and export.

**P1**

- Reference lines, annotations on marks, bins, parameters.
- Alt text, keyboard navigation and screen-reader descriptions for charts and exports.

### 7.6 Dashboards (not planned)

Truefield does not build dashboards. The story outline (§7.7) is the multi-chart format.

### 7.7 Story outline

**P0**

- A project has one **story brief** (§7.9) and an ordered sequence of story points.
- A story point references a worksheet or saved filtered state and pins a snapshot of it.
- Each point has a headline, explanatory text, and optional source/method note and caveats.
- Reorder, duplicate and edit points without changing the underlying worksheet.
- Keep each point linked to its source visualization and data view; flag when the sheet or data has drifted from the snapshot.
- Clearly label estimates, missing values, transformed measures and filters that affect a claim.
- A **headline read-through** view lists the headlines in order, so the author can check that they tell the story on their own.

### 7.8 Chart export and reproducibility

**P0**

- Export an individual chart as high-resolution PNG and SVG; several charts as separate files in one action; copy to clipboard where supported.
- Set image dimensions, background (transparent or solid) and scale suitable for slides.
- Optionally add title, source, date range and method note in a footer or sidecar file.
- Export project data or a transformed table to CSV/Parquet.
- Keep the editable project separate from static images and show when an image is stale relative to its data.

**P2:** a "Made with Truefield" credit on free-plan exports (§7.12). Public share links are not planned before the engine and plans have shipped.

### 7.9 Story method engine (new, P0)

The engine is pure, deterministic code with no network or model calls. The browser app, the server and the MCP server (§7.10) all call the same functions, so output is identical everywhere.

**Story brief (P0).** Fields: audience, what they need to know or do (the action), and the main point in one sentence. All three are written by the author. Truefield may show questions and examples of the form ("A complete sentence with a point of view and what's at stake"), never a filled-in answer from the data.

**Story style (P0).** A per-chart setting, on by default for new worksheets, that applies the design rules at render time:

- Marks are a neutral gray; the author's **focus** values (category values, or series) take a single accent color. No focus set means one color for all marks, never a rainbow.
- Gridlines, chart borders and axis domain lines that carry no information are removed.
- Where a chart has a color split with few enough series to label, the legend is replaced by direct labels at the end of each line or on each bar.
- Headline left-aligned, sentence case; a subtitle carries the aggregation label (§7.5).
- Bars of unordered categories are sorted by value unless the author chose an order.
- Story style never changes the data, the query or the numbers drawn. Turning it off restores the standard theme.

**Story check (P0).** A function that takes a worksheet (plus its rendered values and labels) or a whole story and returns a score from 0 to 100 and a list of findings. Each finding has a rule id, a severity, a plain-language message that explains the principle, and a fix the author can make. Findings critique form; they never supply content. Initial rules:

| id | applies to | flags |
|---|---|---|
| `title.takeaway` | chart | Headline is missing, is the default field-name title, or only names fields ("Revenue by region"). Ask the author what the audience should take away. |
| `focus.none` | chart | More than one category or series and nothing is highlighted. |
| `color.too_many` | chart | More than 5 colored categories or series without a focus. |
| `clutter.style_off` | chart | Story style turned off: gridlines, legend and borders add clutter. |
| `sort.unsorted` | chart | Bars of unordered categories in data order with more than 4 bars. |
| `type.stacked_many` | chart | Stacked bars or stacked areas with more than 3 segments: only the bottom segment can be compared. |
| `type.order_implied` | chart | A line or area over unordered categories. |
| `labels.angled` | chart | Category labels are long enough to be angled. Suggest fewer or shorter categories or a table. |
| `brief.missing` | story | Audience, action or main point is empty. |
| `brief.long` | story | Main point runs over two sentences or 40 words. |
| `story.headlines` | story | A point's headline is empty or is the default chart title. |
| `story.length` | story | No points, or more than 10 points for one main point. |

Severities: `high` (the chart can't make a point as it stands), `medium` (the point is harder to see), `low` (polish). Score = 100 minus 15 per high, 8 per medium, 3 per low, floored at 0. Rules and weights are versioned (`engineVersion`) so a score can be reproduced later.

**Learner-facing rules (P0).** Story check output is the same in every mode. In human-only mode (§7.11) it is the only feedback Truefield gives on the story; no generated text is shown.

### 7.10 Agent access (new, P1)

- An MCP server exposes the engine: `render_chart` (rows, chart type, encodings, brief, focus, optional brand kit; returns SVG/PNG, the compiled spec, the story check), `check_chart`, `check_story` and `describe_rules`.
- Inputs are validated with the same schemas as the app. Rows are capped per call; larger data goes through a server project (§7.1) with its consent rules.
- The server never stores rows sent to `render_chart` beyond the request, unless the caller attaches the result to a project.
- Authentication through the user's Truefield account; usage counts toward the plan (§7.12).
- A free, public skill file tells agents when and how to call Truefield. The skill carries no rules of its own; the engine does.
- Agent access is refused for projects and assignments in human-only mode (§7.11).

### 7.11 Classroom (new, P1)

- **Assignment package:** a teacher attaches a dataset, an objective, a required deliverable (for example: one chart and a three-point story for a stated audience) and a due date, and shares a join code with the class.
- **AI toggle per assignment.** *Agents allowed:* the assignment behaves like any project, and §7.10 access works. *Human-only:*
  - no MCP or API access to the project or its data;
  - the dataset can't be downloaded, and paste into the brief, headlines and story text is blocked;
  - each student gets a variant of the dataset with small, documented perturbations, so answers don't transfer between students or from a shared AI session;
  - Truefield records how the work was made (an edit timeline of actions, with timings) and flags bulk pastes and implausibly fast or uniform input;
  - optional checkpoints ask the student, at random moments, to explain a choice in their own words, written or recorded.
- The teacher sees an **authenticity record** with this evidence for each submission, not a pass/fail verdict.
- Student data is handled as education records under FERPA: minimal collection, no use for training, deletion at the end of the course on the teacher's request.
- **After the course** a student keeps their projects and moves to a free or paid plan (§7.12).

### 7.12 Plans, brand kit and billing (new, P1)

- **Free:** browser app with local mode, story style and story check; a monthly cap on MCP renders; exports carry a small "Made with Truefield" credit (P2).
- **Individual (monthly, no annual commitment):** unlimited renders, no credit, server mode within quotas, slide export presets.
- **Team (per seat, monthly):** everything in Individual plus a **brand kit**: accent and neutral colors, fonts and footer applied by the engine to every chart from every seat and every agent. Seats share the brand kit and billing; projects stay single-author.
- **Education:** free for students and teachers in an assignment; classroom features (§7.11).
- Prices are set from pilot data at a monthly review, not in this PRD.

## 8. User experience principles

- **The author owns the point; Truefield owns the design.** Never write the main point, a takeaway or a conclusion for a learner. Enforce design rules by default.
- **Teach while checking.** Every finding says why the rule exists, in one or two plain sentences.
- **Same engine everywhere.** A chart rendered in the app, on the server or through an agent looks the same and scores the same.
- **Transparent compute.** Make it clear where data lives and when any network access occurs. No silent uploads.
- **Reversible preparation.** Never overwrite source data. Transformations are inspectable, named and undoable.
- **No fake certainty.** Recommendations and checks are suggestions about form, not claims about causation or significance.
- **Progressive disclosure.** A beginner gets the guided path; an expert can inspect SQL, the spec and every rule.

## 9. Technical direction

- **Hosted web app** with a backend API (Next.js, Clerk, Supabase, Vercel per the studio defaults).
- **Two compute paths:** DuckDB-Wasm in a Web Worker for local projects; native DuckDB over object storage for server projects. Active mode always visible; explicit consent before upload.
- **Engine as a pure library** (`lib/story/`): no React, no DOM, no network. It transforms Vega-Lite specs and evaluates rules on worksheet definitions, labels and result rows. The app, the server and the MCP server import it directly.
- **Visualization layer:** Vega-Lite compiled and rendered under a strict CSP with a loader that refuses every URL.
- **Untrusted input:** treat formulas, SQL and imported files as untrusted. User SQL runs sandboxed with no filesystem, network or extension access and with resource limits.
- **Privacy:** no telemetry by default. The classroom edit timeline is recorded only in human-only assignments and is visible to the student.

## 10. Data model concepts

- **Project:** metadata, mode, sources, datasets, worksheets, story brief, story outline, exports, audit.
- **Source / preparation step / dataset / field / calculated field:** as in v1 (§7.2 to §7.4).
- **Worksheet:** query, chart type, encodings, filters, calculations, formatting, **story style flag and focus values**.
- **Story brief:** audience, action, main point.
- **Story point:** headline, text, notes, caveats, pinned snapshot.
- **Story check result:** engine version, score, findings (rule id, severity, message, fix, target).
- **Assignment (P1):** dataset, objective, deliverable, due date, AI mode, variants, submissions, authenticity records.
- **Plan and brand kit (P1):** plan, seats, render quota, brand colors, fonts, footer.

## 11. Build order and release gates

1. **Done in v1:** hosted app, auth, local and server modes, import, profiling, preparation, worksheets, charts, story outline, export.
2. **Story method engine (§7.9):** story style, focus, story brief, story check for charts and stories, surfaced in the worksheet and story views.
3. **Blind test:** before anything in §7.10 to §7.12 is built, compare Truefield-rendered charts with charts a general AI makes from the same data and brief.
4. **Agent access (§7.10)** with the free skill file.
5. **Plans and brand kit (§7.12).**
6. **Classroom (§7.11),** piloted with one course.

**Release gates**

- Story style and story check are on for every new worksheet; turning story style off restores the standard theme without changing data.
- The story check never emits text that states a finding about the data; tests assert that messages contain no data values beyond field and category names.
- The same worksheet and values produce the same spec and the same score in the browser and on the server.
- Blind test: in at least 4 of 5 dataset pairs, a majority of reviewers prefer the Truefield chart over a general AI's chart.
- All v1 gates still hold: projects reopen intact, removed sources produce a relink state, dedupe previews and undoes, exports match the project, local projects reopen offline.

## 12. Success metrics

- **Quality:** blind-test win rate; median story-check score of exported charts; share of exported charts with a focus set.
- **Activation:** time to first chart; share of new projects with a brief filled in.
- **Teaching:** share of story-check findings resolved before export; score change from first draft to export.
- **Agents:** weekly MCP renders; share of agent renders that pass with no high findings.
- **Revenue:** free-to-paid conversion; team seats; students converting after a course.
- **Trust:** project reopen success, export failure rate, crash-free sessions.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| A general AI catches up on chart design. | Truefield's value is enforcement and consistency, not taste alone. Agents call Truefield, so better models make better content for the same rules. Keep the rule set versioned and measured by the blind test. |
| Rules become rigid or wrong for a case. | Every rule explains itself; the author can turn story style off for a chart; findings are suggestions with severities, not blocks. |
| The story check drifts into writing conclusions. | Messages are templates over field and category names only; a release-gate test enforces it (§11). |
| Human-only mode is defeated by computer-use agents. | No promise of detection (§4). Raise the cost (no API, per-student variants, no paste) and record process evidence for the teacher. |
| Free tier cost from agent renders. | Monthly render cap; rows capped per call; server projects for large data. |
| Student data obligations. | FERPA handling in §7.11; recording only in human-only assignments; visible to the student. |
| Brand confusion with Knaflic's company. | Never use the "Storytelling with Data" name; cite the method as a public reference. |
| v1 risks (browser limits, fuzzy dedupe, lost local storage, schema drift from external tools) | v1 mitigations stand: benchmarks and published limits, approval for fuzzy merges, backups and relink, schema validation on re-import. |

## 14. Open decisions

1. Exact Individual and Team prices (set at a monthly review with pilot data).
2. Which agent platforms to support first for §7.10 (Claude, ChatGPT, both).
3. Perturbation method for per-student dataset variants that keeps the assignment's lesson intact.
4. Whether brand kits allow more than one accent color.
5. First pilot course and first team customer.

## 15. Product thesis to test

Models will keep getting better at content and stay average at design, because they learn from average charts. A deterministic engine that owns design, checks the story and teaches its rules makes every chart better, whether a student, a professional or an agent made it. Truefield wins if its charts beat a general AI's charts in a blind test and people pay to get that result inside the tools they already use.

## 16. References

- Cole Nussbaumer Knaflic, *Storytelling with Data* (Wiley, 2015): context and the big idea, choosing an effective visual, eliminating clutter, focusing attention, thinking like a designer, and telling a story. Truefield applies these principles under its own name.
- DuckDB-Wasm: [overview](https://duckdb.org/docs/current/clients/wasm/overview). Browser storage: [MDN storage quotas](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).
- Model Context Protocol: [specification](https://modelcontextprotocol.io).

## 17. What changed from v1

| v1 (2026-12-04) | v2 (2026-12-06) |
|---|---|
| A solo analysis workbench with a Tableau-like workflow | A story-first product whose core is a deterministic design and story engine |
| AI analysis disabled | AI is a channel: agents call the engine (§7.10). Learners can be held to human-only mode (§7.11). The engine itself uses no AI |
| Students and professionals | Plus teachers and agents |
| Solo only; no sharing, teams or public URLs | Projects stay single-author; teams share a brand kit and billing; a free-plan export credit is P2 |
| Story outline as notes | Story brief, headline read-through and story check |
| No pricing | Free, Individual and Team, billed monthly; Education free (§7.12) |
| v1 §7.1 to §7.5 and §7.8 | Kept, lightly edited |
