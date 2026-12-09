# Truefield hill-climb rubric

The judge scores each criterion 0–10. The harness computes the total from the weights below (max 100). The PRD (`docs/PRD.md`) is the source of truth for every decision. Where this rubric and the PRD disagree, the PRD wins. The one exception is security: the safety requirements below apply even where the PRD is silent.

| id | weight | criterion | what a 10 looks like | PRD refs |
|---|---|---|---|---|
| C1 | 2 | **PRD fidelity** | Does what the PRD asks, in the priority it asks (P0 before P1). Cites sections. Builds nothing listed as a non-goal (§4: co-editing, dashboards, generated conclusions for learners) and respects the §11 build order. | §4, §7, §11 |
| C2 | 2 | **Correctness** | Fixes the stated issue at its root cause, not the symptom. Handles the edge cases named in the problem. No regressions. | — |
| C3 | 1 | **Transparent compute and privacy** | Local mode never uploads, needs no account and reopens offline. Server mode uploads only after consent that shows destination, size and retention. The active mode is always visible. Server data is private to its owner, with working deletion. No telemetry by default. | §1, §7.1, §7.2, §8, §9 |
| C4 | 1 | **Traceability and reversibility** | Source files stay unchanged. Every transform is a named, undoable step. Story points and exported charts link back to visual, calculation, filter and source, and stale exports are flagged. | §7.3, §7.7, §7.8, §8 |
| C5 | 1 | **Explainability for learners** | A college student on an assignment can follow it: guided steps, plain labels, chart suggestions with reasons, visible aggregation, sampled vs full data marked, caveats shown. Never writes conclusions for the user. Experts can still inspect SQL. | §4, §5, §8 |
| C6 | 1 | **Scale, both paths** | Browser: heavy work in a Web Worker, no full table in the UI, memory and quota detected. Server: data stays in object storage and a columnar engine (not app-database rows), with quotas, job limits, retries and failures that never corrupt the project. | §7.2, §9 |
| C7 | 1 | **Simplicity and scope** | Smallest change that solves the problem. Studio defaults unless the PRD needs otherwise. No speculative abstractions, no new dependencies without a reason. | §4, §13 |
| C8 | 1 | **Verifiability** | Comes with evidence: a failing-then-passing test, a repro, a benchmark or a screenshot. Claims without evidence score ≤ 4. | §11 Release gates |

## Blocking defects

Any of these makes the verdict `revise` or `reject`, whatever the score:

- Local-mode data leaves the device, or server-mode data is uploaded without explicit consent showing destination, size and retention.
- One user's project, file or query result is reachable by another user (missing RLS, unscoped storage path, guessable URL).
- User-supplied SQL, formulas or files can execute with server privileges: reading the server filesystem, reaching the network, loading extensions, or escaping resource limits.
- Mutates or overwrites an original source file.
- Silently merges fuzzy duplicates or applies a transform with no undo.
- Contradicts a P0 requirement, or ships a §4 non-goal or a deferred feature.
- Presents a chart recommendation or narrative as causal or significant fact, or generates an assignment answer.
- Claims a fix works with no evidence.

## Acceptance

`accept` needs a computed score ≥ 85 and zero blocking defects.
