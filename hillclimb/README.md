# Hill climb

Every issue on Truefield gets climbed against a second LLM before it lands. Claude writes the solution. Codex (`gpt-6.2-sol`, read-only sandbox) solves the same issue blind, then judges each of Claude's rounds against `docs/PRD.md` and `rubric.md`. A round counts only if it beats the best score so far.

## When to climb

- Any bug that survives a first fix attempt, or any failing test whose cause is not obvious.
- Any architecture, data-model, library or UX decision the PRD does not settle on its own.
- Anything touching local-first privacy, source preservation, undo or story-to-evidence links.

Typos, renames and formatting changes skip the climb.

## Loop

```bash
node hillclimb/hc.mjs new <slug> "<title>"   # 1. scaffold; fill problem.md with symptom, PRD §, done-when
node hillclimb/hc.mjs rival <slug>           # 2. Codex solves blind (run before reading its answer)
#                                              3. Claude writes candidate-1.md: change, PRD §, evidence
node hillclimb/hc.mjs judge <slug>           # 4. Codex scores the latest candidate
#                                              5. exit 10: write candidate-N+1.md from the feedback, go to 4
#                                                 exit 0: accept, land the change
#                                                 exit 20: stop, ship the best round or escalate to Nate
node hillclimb/hc.mjs status
```

Rules:

1. **Blind first.** Run `rival` before writing candidate-1, and do not read `rival.md` until the first judgment. This keeps the two attempts independent.
2. **Only climb up.** If a round scores at or below the best, revert to the best candidate and try a different change. Do not stack edits on a worse round.
3. **Evidence or it did not happen.** A candidate includes test output, a repro or a benchmark. The rubric caps claims without evidence at 4 on C8.
4. **Steal from the rival.** When `rival_does_better` names something real, adopt it and say so.
5. **Stop rules.** Accept at ≥ 85 with zero blocking defects. Stop after 2 rounds with no gain, or after 5 rounds. On a stop, ship the best round only if it has no blocking defect; otherwise escalate.
6. **The PRD wins.** If the judge and the PRD disagree, the PRD wins. Note the disagreement in the candidate.

## UI/UX track

Every screen must reach **8/10 on all eight dimensions** of `ui-rubric.md`, with no blocking defect. Codex judges from screenshots plus the code the candidate names.

```bash
node hillclimb/hc.mjs shoot <slug> <round> import-empty=http://localhost:5173/ import-empty=http://localhost:5173/@1280x800
node hillclimb/hc.mjs ui <slug>             # exit 0 when every score on every screen is >= 8
```

Screenshots go in `issues/<slug>/shots-<round>/`. Any PNG placed there counts, so Playwright can add hover, dialog and error states. Rounds rank by their lowest score first, then their mean, so fixing the weakest dimension always counts as climbing. Motion can't be seen in a still, so U4 is judged from the `motion/react` code.

## Decisions vs fixes

C8 (evidence) caps a pure decision near 4 until code runs, so a decision issue alone tops out around 80. Clear its blocking defects in the decision climb, then prove the rest in the first slice that implements it, and judge that slice as its own issue.

## Files

```
hillclimb/
  hc.mjs              runner (no dependencies)
  rubric.md           8 weighted engineering criteria from the PRD, blocking defects, accept bar
  ui-rubric.md        8 UI/UX dimensions from DESIGN.md + PRD §8, pass = every score >= 8
  judge.schema.json   structured output contract for the engineering judge
  ui-judge.schema.json  structured output contract for the UI judge
  issues/<slug>/
    problem.md        the issue
    rival.md          Codex's blind solution
    candidate-N.md    Claude's round N
    judge-N.json      Codex's scores for round N, plus computed_score
    shots-N/          screenshots for the UI judge
    ui-judge-N.json   Codex's UI scores for round N, plus ui_min and ui_mean
    log.md            one row per round
```

Settings: `HC_CODEX` (command that runs Codex; defaults to the CLI bundled in the ChatGPT app, else `codex` on PATH. The global npm CLI 0.46.0 is rejected by the server), `HC_MODEL` (default `gpt-6.2-sol`; the account's catalog is in `~/.codex/models_cache.json`) and `HC_EFFORT` (default `high`). The harness computes the total from the weighted criteria, so the judge's own `score` field is only a sanity check.
