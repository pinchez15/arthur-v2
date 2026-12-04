# Product Requirements Document: Data Storytelling Studio

**Working title:** Arthur  
**Status:** Product concept / MVP definition  
**Product type:** Browser-based data analysis and visualization web app  
**Primary audiences:** College students completing statistics/data-visualization assignments, and professionals who need to analyze and communicate business or research data.

## 1. Product summary

Arthur is a browser-based data visualization and storytelling app for students and professionals. It combines an approachable guided workflow for class assignments with a more flexible analytical workbench for professional projects. A user imports data, profiles and cleans it, explores it through drag-and-drop analysis, saves multiple charts as worksheets, and arranges those views into a private, evidence-backed story.

The core product promise is: **go from raw files to a clear, explainable set of visualizations you can use in your own presentation.**

The product is a hosted web app for one person working at a time. Users can analyze smaller or sensitive datasets in the browser, or explicitly use server-side processing when a dataset exceeds local limits. Projects preserve data preparation, chart definitions, and a private narrative outline. The primary output is individual chart images for the user’s own slides or documents; there is no collaboration or publishing workflow.

## 2. Problem

Students and professionals both need to turn raw data into a clear explanation, but they start from different constraints.

- Students need to complete an assignment, choose appropriate visualizations, understand what the charts show, and submit work that meets a rubric. They may have limited experience cleaning data or interpreting statistical output.
- Professionals need to work with inconsistent files, combine data, validate assumptions, and present defensible findings to colleagues or clients.
- Both groups often build one-off charts in spreadsheets, lose the trail of cleaning steps, and paste screenshots into slides without preserving the connection to the underlying data.
- Large files can make ordinary spreadsheets slow or unreliable, while enterprise BI tools can impose too much setup for a single analysis.

Arthur should make the work approachable for students and rigorous enough for professionals, while keeping the chain from source data to conclusion visible.

## 3. Product goals

1. Let students complete a statistics visualization assignment through a guided, understandable workflow.
2. Let professionals independently explore and explain real-world datasets without first building a full BI stack.
3. Support browser-local analysis for privacy and convenience, plus explicit server-backed processing when a dataset exceeds local limits.
4. Make common cleaning and duplicate review accessible, reversible, and auditable.
5. Let users create multiple worksheets and arrange evidence into a private, ordered narrative.
6. Help users explain what a visualization encodes and what it can and cannot support, without inventing conclusions.
7. Export individual chart images at presentation quality, with optional source and method notes.

## 4. Non-goals for the first release

- A full learning management system, gradebook, or assignment-submission platform.
- A substitute for a statistics course, instructor feedback, or professional statistical review.
- Multi-user collaboration, invitations, shared workspaces, or organization-wide publishing.
- Real-time streaming, live operational monitoring, or scheduled refresh servers.
- A general-purpose ETL replacement or a visual programming language for arbitrary pipelines.
- Autonomous AI conclusions presented as facts or generated assignment answers that students cannot explain.
- Building an in-house fuzzy matching research system; use established algorithms and explain their limits.
- Matching every chart type or connector offered by mature enterprise BI products.

## 5. Target users and primary jobs

### Primary: college student completing a statistics or data-visualization assignment

Has an assignment prompt or rubric and a dataset, but may not know which chart to choose, how to handle missing or duplicate values, or how to describe the result accurately.

**Job:** “Help me explore my data, choose an appropriate chart, understand what it shows, and produce a clear submission I can explain.”

**Product needs:** a guided assignment workflow, understandable chart suggestions, plain-language explanations of axes/aggregation, accessible templates, source/method notes, and high-resolution graph-image exports for assignments and presentations. The product should show reasoning and caveats rather than write unsupported conclusions for the student.

### Primary: professional analyst, operator, consultant, or researcher

Has a business or research question and one or more messy files or data sources. Needs to clean, join, compare, and present findings efficiently.

**Job:** “Let me combine and inspect my data, keep a record of what I changed, and build a defensible explanation for other people.”

**Product needs:** larger-dataset options, repeatable transformations, multiple worksheets, project portability, privacy controls, and high-quality chart exports for personal use.

### Shared core

Both audiences need fast import, trustworthy summaries, multiple views, clear storytelling, and a visible link between claims and evidence. The experience should expose advanced controls progressively rather than maintaining two separate products.

## 6. Core user journey

1. **Create a project.** Start a private, solo project and choose local analysis or server processing if needed. The project is never shared by default.
2. **Add data.** Import CSV, TSV, XLSX, Parquet, or JSON files. Preview rows and columns before adding them. Preserve the original source unchanged.
3. **Profile.** Show row count, field types, null counts, distinct counts, likely dates, numeric ranges, and possible duplicate keys. Let the user inspect a sample and query the full dataset.
4. **Prepare.** Rename fields, change types, trim and normalize text, replace values, split or combine columns, filter rows, remove exact duplicates, or review likely fuzzy duplicates. Save each operation as a named, reversible step.
5. **Relate.** Join or union tables using guided field matching, with a preview of join cardinality and rows that fail to match.
6. **Explore.** Drag fields onto shelves or drop them into a chart canvas. Create a worksheet, switch chart types, filter, group, sort, aggregate, and add calculated fields.
7. **Organize.** Save, group, and reorder worksheets. Apply a filter to one chart or selected related charts.
8. **Tell the story.** Create an ordered private outline of charts, each with a title, explanatory text, source/method notes, and caveats.
9. **Use the charts.** Download one or more charts as image files for the user’s own presentation. Optionally include a source/method note in the project; no public dashboard or shared presentation is created.

## 7. Functional requirements

### 7.1 Solo project and compute mode

**P0 — MVP**

- Create, open, duplicate, rename, export, and import a private project from the browser UI.
- A project belongs to one user. Do not provide invitations, shared workspaces, comments, or collaborative editing.
- Let the user select local browser processing or server-side processing. Explain whether source data will leave the device before upload. Local-only projects should not require an account; server-backed projects use a personal account.
- Save project structure, source definitions, transformation steps, worksheets, story outline, and calculated fields.
- In local mode, persist project state in browser storage where available and offer project backup/export. Detect unavailable or revoked file access and provide a relink/re-import flow.
- In server mode, save the project and dataset to the user's private account; provide explicit deletion and data-retention controls.
- Show save status and whether each project is local or server-backed.
- Cache the application shell as an installable PWA so local projects may reopen offline after first load, subject to browser storage limits.

**P1**

- Optional encrypted project archive and password-protected chart exports.
- Personal project notes, last updated date, and source inventory.

### 7.2 Import and scale

**P0 — MVP**

- Support CSV/TSV, XLSX, Parquet, and JSON import using the browser file picker or drag-and-drop. Local mode must never upload files; server mode must show the upload destination, size, and retention policy before transfer.
- Import multiple files as separate tables; append compatible files as a union.
- Preview a representative sample, delimiter, encoding, header row, and inferred types before import.
- Let the user override type inference and select a date locale.
- Show import progress, estimated size where possible, and actionable errors.
- Query large files without requiring all rows to be displayed in the grid. Run import and analytics in a Web Worker so long queries do not block the interface.
- Show row count and field count; estimate local storage needs or server usage; warn before operations that may use substantial memory or disk. Handle browser quota errors or server job failures without corrupting the project.
- Support user-selected local files with browser-local processing and uploaded files with server-side processing. Keep query results and transformation steps attached to the project.

**Initial performance target:** Establish supported file-size and row-count limits through browser benchmarks. The first launch target is a 1 GB CSV on a modern laptop, without freezing the interface or requiring a full in-memory copy in the UI. Query performance on larger files is best-effort and depends on browser memory limits, available origin storage, hardware, and file shape. Do not promise native-desktop scale in browser mode; communicate limits and offer server processing as an explicit alternate path in the MVP.

### 7.3 Data profiling and preparation

**P0 — MVP**

- Display per-column type, null count/rate, distinct count, min/max for numeric/date fields, and a frequency preview for categorical fields.
- Provide a data grid with sort, search, filter, and column hide/reorder controls. Grid must virtualize rows and avoid loading entire large tables into the UI.
- Preserve source files. All edits create named transformation steps or derived tables.
- Provide reversible operations: rename field, change type, trim whitespace, case normalization, replace values, fill nulls with a specified value, split column, combine columns, filter rows, remove columns, and remove exact duplicate rows.
- For exact deduplication, let users choose key fields and preview counts before applying; support “keep first,” “keep last,” or aggregate selected fields only where unambiguous.
- Provide fuzzy duplicate review for selected text fields: show candidate clusters, similarity method/threshold, and values side by side. Never silently merge records. Let the user approve, reject, or edit each proposed cluster.
- Let the user undo/redo preparation steps and inspect a before/after row-count summary.
- Keep an audit trail of operation name, parameters, affected row count, timestamp, and whether the step is reversible.
- Include a SQL editor for users who want to author a query; generated operations should remain inspectable as SQL or equivalent documented steps.

**P1**

- Saved cleaning recipes that can be applied to new files with matching schemas.
- A guided type and date parsing correction view.
- More advanced entity resolution and reconciliation against a user-supplied reference table.

**Cleaning strategy:** Build common, safe transformations natively on top of the browser-local query engine. For difficult text clustering and reconciliation, offer a documented round trip to OpenRefine through a downloaded CSV/TSV plus re-import and schema validation. This keeps the MVP in the web app while reusing a mature external tool. Keep the original dataset and record the re-imported file as a new source version. The user must confirm that row counts and key fields still match expectations.

### 7.4 Combining data

**P0 — MVP**

- Join tables on one or more fields using inner, left, right, and full joins.
- Union tables with compatible columns, showing unmatched columns and type conflicts.
- Preview expected join expansion and duplicate key counts before executing.
- Provide a left-join match-rate summary and a sample of unmatched records.
- Allow users to rename fields to resolve collisions.
- Save joins/unions as named data-source steps in the project.

**P1**

- Relationship-based model for multiple tables without forcing a single flattened table.
- Common connectors to Google Sheets and databases, only after local-file workflows are strong.

### 7.5 Visual analysis

**P0 — MVP**

- A field browser organized into dimensions, measures, and date fields, with search.
- Drag-and-drop or click-to-build chart workflow.
- Support bar, stacked bar, line, area, scatter, histogram, box plot, heatmap, map, and table/crosstab views.
- Automatically recommend a reasonable default chart from selected fields; always let the user change it.
- Configure axes, labels, titles, colors, sorting, aggregation, number/date formatting, and null handling.
- Support filters for categorical, numeric range, date range, and top-N values.
- Show an explicit aggregation label when measures are summarized.
- Support calculated fields with basic arithmetic, conditionals, date parts, string cleanup, and common aggregate functions.
- Allow a user to duplicate, rename, group, and reorder worksheets.
- Cross-filter or highlight related charts when the user selects a mark, with a clear reset action.
- Let users inspect underlying records for a selected mark, with row limits and export.

**P1**

- Parameters, bins, sets, reference lines, forecasting, maps with custom geo fields, and richer annotation tools.
- Alt text and accessible color palettes, keyboard navigation, and screen-reader descriptions for charts and chart exports.

### 7.6 Dashboards (deferred)

Dashboard composition is not required for the MVP. Saved worksheets and the private story outline provide the core multi-visual workflow. A personal dashboard canvas may be added later for users who want to arrange views during analysis, but it is not a sharing or export format.

### 7.7 Storytelling and presentation

**P0 — MVP**

- Create a named story as an ordered sequence of story points.
- A story point can reference a worksheet or saved filtered state.
- Each point supports a headline, explanatory text, and an optional source/method note.
- Reorder, duplicate, and edit story points without changing the underlying worksheet.
- Review the private story outline in-app and open each linked chart or filtered state.
- Keep each point linked to its source visualization and underlying data view.
- Clearly label estimates, missing values, transformed measures, and filters that affect a claim.

**P1**

- Presenter notes and annotations on marks.

### 7.8 Chart export and reproducibility

**P0 — MVP**

- Export an individual chart as high-resolution PNG and SVG.
- Let users set image dimensions, background (transparent or solid), and scale suitable for slides.
- Support exporting several selected charts as separate image files in one action.
- Copy a chart image to the clipboard where the browser supports it.
- Optionally add chart title, source, date range, and method note to a small footer or sidecar text file.
- Export project data or a transformed table to CSV/Parquet when useful for the user's own work.
- Keep the editable project separate from static chart images and show when a chart image is stale relative to its data.

**Explicitly out of scope:** exporting a dashboard or complete story as a presentation, public dashboard publishing, shareable web story URLs, and inviting other people into a project.

## 8. User experience principles

- **Solo by design:** Treat the project as one person’s private analytical workspace.
- **Transparent compute:** Make it clear where the data resides and when any network access occurs.
- **Explore before modeling:** Open a useful sample quickly, but show whether statistics are sampled or computed over the full dataset.
- **Reversible preparation:** Never overwrite source data. Make transformations inspectable, named, and undoable.
- **Explain uncertainty:** Distinguish exact duplicates from likely duplicates; distinguish full-data values from samples or approximations.
- **Story is a first-class workspace:** Users can sequence charts with their own notes, then export individual visuals for their own presentation.
- **Progressive disclosure:** A beginner can use drag-and-drop; an expert can inspect SQL and field lineage.
- **No fake certainty:** Chart recommendations and narrative prompts are suggestions, not claims about causation or significance.

## 9. Technical direction for the web app (initial recommendation)

This is a product-level direction, not a final implementation lock.

- **Hosted web app:** Deliver a standard browser application with a backend API. No Mac-only download is required. An installable PWA can be added for convenience, but it is not the product boundary.
- **Two compute paths:** Use DuckDB-Wasm in a Web Worker for small/private local projects. Use a server-side analytical worker for larger files or work that needs reliable persistence. No collaboration or sharing features are required. Make the active mode visible and require explicit consent before uploading a local file.
- **Backend services:** Provide optional personal accounts, project metadata, usage limits, secure upload, object storage, and background job orchestration. Keep source data private to its owner and provide deletion/export controls. No invitations or team roles.
- **Scale path:** For server-side analysis, store uploaded source files in object storage and query them with an analytical engine suited to columnar files; avoid moving full datasets into ordinary application databases. Enforce per-project quotas, job limits, and retention rules.
- **Browser limits:** WebAssembly memory and browser storage vary by browser and device. The client must detect capabilities, benchmark supported browsers, provide graceful fallback, and avoid promising unlimited local dataset size. Use browser-managed storage such as OPFS where supported, but treat it as quota-managed storage.
- **File access:** Use the standard file picker and drag-and-drop as the baseline. Direct file/directory handles are an enhancement because browser support and permission persistence vary. When local persistence is unavailable, offer project export/import and clear recovery guidance.
- **Project portability:** Use a versioned project manifest and client-side ZIP export/import. Let users include source files or package only metadata and derived assets. Show which sources are excluded and will need relinking.
- **Visualization layer:** Use an established web visualization library with accessible SVG/canvas rendering; keep chart specifications independent of the UI framework so exports remain stable.
- **Preparation:** Implement common deterministic operations as SQL-backed transformations. Use OpenRefine as an optional external workflow for advanced clustering/reconciliation, with a controlled download/re-import boundary.
- **Privacy and trust:** Show whether a project is local or server-backed. No silent uploads. Make retention, deletion, and export understandable; there is no project-sharing workflow. Keep optional AI analysis disabled until the product can clearly distinguish suggestions from statistical evidence.

## 10. Data model concepts

- **Project:** metadata, file references, connection configuration, and saved assets.
- **Source:** original file or local database table, schema snapshot, fingerprint, and refresh state.
- **Preparation step:** operation, parameters, parent step, output schema, row counts, and validation status.
- **Data source:** one or more sources and transformations presented to the visualization layer.
- **Field:** name, type, role, formatting, lineage, and optional description.
- **Worksheet:** query, chart type, encodings, filters, calculations, and visual formatting.
- **Story outline:** ordered points with narrative text and references to worksheets or filtered chart states.
- **Export:** output format, creation time, project version, source freshness, and included assets.

## 11. MVP scope and release gates

### MVP must prove

A student can take an assignment dataset, inspect and clean it, create appropriate charts, explain them, and export graph images for an assignment. A professional can take multiple files, join and clean them, build several views, sequence a private story, and export graph images for a presentation. Both paths preserve the source-to-claim trail; local or server-side compute is selected based on dataset size and user choice.

### Suggested MVP build sequence

1. Hosted web app, project/auth API, local browser mode, secure file upload, server-side job foundation, profiling, and virtualized data grid.
2. Transformation history, common cleaning, exact dedupe, join/union, and SQL inspection.
3. Worksheet builder, core chart types, filters, calculations, and saved worksheets.
4. Private story outline linking notes and chart states.
5. High-quality chart image export, project backup, and recovery flows.

### Release gates

- A first-time student can move from a sample assignment dataset to a correct chart without consulting documentation. A professional can select local or server processing before importing a larger dataset.
- A saved project reopens with its worksheets, story outline, and transformations intact.
- Removing a source file produces a clear relink/recovery state rather than a silent empty chart.
- Exact deduplication can be previewed and undone; fuzzy matches require explicit user approval.
- PNG/SVG chart exports show the same filters and values as the project at export time.
- A previously loaded local project can be reopened offline in a supported browser, subject to browser-local storage availability. A server-backed project indicates that a network connection is required.

## 12. Success metrics

**Activation**
- Time from first launch to first chart.
- Share of new projects that import data and create at least one worksheet in the first session.

**Depth**
- Share of active projects with 3+ worksheets.
- Share of active projects with at least 3 story points.
- Median number of transformation steps reviewed or applied per project.

**Trust and repeat use**
- Project reopen success rate across supported browsers.
- Export completion rate and export failure rate.
- Percentage of users who return to an existing project within 30 days.
- User-reported confidence that transformations and source data are understandable.

**Performance**
- Import/profile time by file size and schema width.
- P50/P95 chart query latency on representative datasets.
- Peak memory use and crash-free session rate.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| “Large datasets” means different things across users and laptops. | Define benchmark files, show memory/disk expectations, query data on disk, and publish tested limits. |
| Fuzzy deduplication incorrectly combines distinct people or businesses. | Present candidates for review; require approval; preserve original rows and decisions. |
| Storytelling becomes decorative slides disconnected from data. | Keep each point linked to a visualization state, calculation, filter set, and source. |
| Browser-local projects can be lost if site storage is cleared or source access is revoked. | Provide exportable backups, source fingerprinting, relinking, storage warnings, and portability checks. |
| Supporting too many chart types slows the product. | Ship a focused set of common charts; add types based on evidence from real analyses. |
| Optional connectors or AI features weaken privacy expectations. | Keep them off by default, ask explicitly, and show what leaves the device. |
| Integrating external cleaning tools creates schema drift. | Validate imported schema and row counts; create a new source version; never silently replace a prior step. |

## 14. Open decisions for discovery

1. Which browsers and operating systems should be officially supported at launch?
2. Which initial group should be recruited for pilots: statistics students, instructors, or solo professionals?
3. What file-size limits and cloud-processing costs are acceptable for the professional server mode?
4. Which image export options matter most: transparent PNG, SVG, slide-sized presets, or clipboard copy?
5. Should projects copy imported sources into browser-managed storage by default, or ask users to reselect files when reopening a local project?
6. Which professional workflow should be the first test bed: sales/operations, finance, healthcare, public datasets, or client consulting?

## 15. Product thesis to test

The product thesis is **a solo data-analysis workspace that helps students make explainable visual choices and helps professionals turn messy files into defensible charts**. The core workflow is private project → clean and analyze data → save multiple views → sequence the explanation → export chart images into the user’s own presentation. Server processing exists to handle larger datasets, not to enable collaboration.

## 16. Reference points

- DuckDB-Wasm runs queries client-side in the browser and uses Arrow for data exchange; its documentation also describes WebAssembly memory and browser constraints: [DuckDB-Wasm overview](https://duckdb.org/docs/current/clients/wasm/overview). Browser-managed storage is quota-limited and browser-specific: [MDN storage quotas](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), [MDN OPFS](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system).
- OpenRefine documents data transformations, clustering, and reconciliation workflows; its clustering documentation cautions that syntactic similarity is not the same as semantic entity resolution: [OpenRefine manual](https://openrefine.org/docs.html), [clustering methods](https://openrefine.org/docs/technical-reference/clustering-in-depth).
- The remembered Tableau-era workflow is used here as a product reference: local data exploration, saved worksheets, and story points. The app is a web product and does not attempt to specify Tableau compatibility. Browser-managed storage and WebAssembly constraints are first-class product requirements, not implementation footnotes.
