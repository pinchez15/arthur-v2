#!/usr/bin/env node
// Truefield hill climb: Claude proposes, Codex (another LLM) competes and judges.
// Usage:
//   node hillclimb/hc.mjs new <slug> "<title>"   scaffold an issue
//   node hillclimb/hc.mjs rival <slug>           Codex solves blind -> rival.md
//   node hillclimb/hc.mjs judge <slug> [round]   Codex scores candidate-<round>.md -> judge-<round>.json
//   node hillclimb/hc.mjs shoot <slug> <round> <name>=<url>[@WxH] ...   headless-Chrome screenshots -> shots-<round>/
//   node hillclimb/hc.mjs ui <slug> [round]      Codex judges UI/UX from shots-<round>/*.png + code -> ui-judge-<round>.json
//   node hillclimb/hc.mjs status [slug]          show the climb
// Exit codes for judge and ui: 0 accept, 10 revise (climb again), 20 stop and escalate to Nate, 1 error.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HC = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HC);
const ISSUES = path.join(HC, "issues");
const SCHEMA = path.join(HC, "judge.schema.json");
const UI_SCHEMA = path.join(HC, "ui-judge.schema.json");
const UI_DIMS = ["U1", "U2", "U3", "U4", "U5", "U6", "U7", "U8"];
const UI_PASS = 8;
const CHROME = process.env.HC_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const WEIGHTS = { C1: 2, C2: 2, C3: 1, C4: 1, C5: 1, C6: 1, C7: 1, C8: 1 };
const ACCEPT_SCORE = 85;
const MAX_ROUNDS = 5;
const PLATEAU_ROUNDS = 2; // stop when this many rounds in a row fail to beat the best
const MODEL = process.env.HC_MODEL || "gpt-6.2-sol";
const EFFORT = process.env.HC_EFFORT || "high";
// The ChatGPT desktop app ships a current Codex CLI; the global npm one can lag and get rejected.
const APP_CODEX = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";
const CODEX = (process.env.HC_CODEX || (fs.existsSync(APP_CODEX) ? APP_CODEX : "codex")).split(" ");

const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null);
const die = (msg) => { console.error(`hc: ${msg}`); process.exit(1); };
const issueDir = (slug) => {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) die("slug must be kebab-case");
  return path.join(ISSUES, slug);
};
const rounds = (dir) =>
  fs.readdirSync(dir).map((f) => f.match(/^candidate-(\d+)\.md$/)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
const judged = (dir, prefix = "judge") =>
  rounds(dir).map((n) => ({ n, j: JSON.parse(read(path.join(dir, `${prefix}-${n}.json`)) || "null") })).filter((r) => r.j);

function codex(prompt, outFile, { schema, images = [] } = {}) {
  const args = [
    "exec", "-s", "read-only", "-C", ROOT, "--skip-git-repo-check", "--color", "never",
    "-m", MODEL, "-c", `model_reasoning_effort="${EFFORT}"`, "-o", outFile,
  ];
  if (schema) args.push("--output-schema", schema);
  for (const img of images) args.push(`--image=${img}`);
  args.push("-");
  fs.rmSync(outFile, { force: true });
  const t0 = Date.now();
  const r = spawnSync(CODEX[0], [...CODEX.slice(1), ...args], { input: prompt, encoding: "utf8", maxBuffer: 64 << 20, timeout: 20 * 60 * 1000 });
  if (r.error) die(`codex failed to start: ${r.error.message}`);
  const fail = (why) => { fs.rmSync(outFile, { force: true }); die(`${why}\n${(r.stderr || r.stdout || "").slice(-2000)}`); };
  if (r.status !== 0) fail(`codex exited ${r.status}`);
  if (!(read(outFile) || "").trim()) fail("codex wrote no output");
  return ((Date.now() - t0) / 1000).toFixed(0);
}

function context() {
  return [
    "# Product context",
    "The product is **Truefield**, a data storytelling app whose core is a deterministic story method engine (lib/story/), with a local (browser) and a server compute path.",
    "Audiences: students and teachers, professionals, and AI agents calling Truefield over MCP. The PRD below is the source of truth for every decision.",
    "Studio defaults (pnpm, Next.js App Router, TypeScript, Clerk, Supabase Postgres + Storage with RLS, Inngest, Tailwind, shadcn/ui, Vercel) apply unless the PRD needs otherwise.",
    "", "## PRD", read(path.join(ROOT, "docs/PRD.md")),
    "", "## Rubric", read(path.join(HC, "rubric.md")),
  ].join("\n");
}

function cmdNew(slug, title) {
  const dir = issueDir(slug);
  if (fs.existsSync(dir)) die(`${slug} exists`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "problem.md"), `# ${title || slug}

## Problem
<!-- What is wrong or undecided. Symptom, repro steps, error text. -->

## Constraints
<!-- PRD sections that apply (cite §), files involved, what must not change. -->

## Done when
<!-- Observable checks: test names, commands, screenshots. -->
`);
  fs.writeFileSync(path.join(dir, "log.md"), `# Climb log: ${slug}\n\n| round | score | best | verdict | blocking | note |\n|---|---|---|---|---|---|\n`);
  console.log(`created ${path.relative(ROOT, dir)}/problem.md. Fill it in, then write candidate-1.md.`);
}

function cmdRival(slug) {
  const dir = issueDir(slug);
  const problem = read(path.join(dir, "problem.md")) || die("no problem.md");
  const prompt = `${context()}

# Your task
You are competing with another AI engineer on the issue below. You cannot see their answer.
Write your own best solution. Read any repo files you need, but do not modify anything.
Return markdown with: root cause or decision, the change (code or diff where relevant), how it satisfies the PRD (cite §), risks, and how to verify it.
Be concrete and as small as the problem allows.

# Issue
${problem}`;
  const secs = codex(prompt, path.join(dir, "rival.md"));
  console.log(`rival.md written in ${secs}s`);
}

const height = (j) => j.computed_score - (j.blocking_defects.length ? 1000 : 0);

function score(j) {
  let total = 0;
  for (const [id, w] of Object.entries(WEIGHTS)) {
    const c = j.criteria.find((x) => x.id === id);
    if (!c) die(`judge omitted criterion ${id}`);
    total += w * Math.max(0, Math.min(10, c.score));
  }
  return total;
}

function cmdJudge(slug, roundArg) {
  const dir = issueDir(slug);
  const problem = read(path.join(dir, "problem.md")) || die("no problem.md");
  const all = rounds(dir);
  if (!all.length) die("no candidate-N.md yet");
  const n = roundArg ? Number(roundArg) : all.at(-1);
  const candidate = read(path.join(dir, `candidate-${n}.md`)) || die(`no candidate-${n}.md`);
  const rival = read(path.join(dir, "rival.md"));
  const prior = judged(dir).filter((r) => r.n < n).at(-1);

  const prompt = `${context()}

# Your task
You are an adversarial reviewer and a competitor. Judge the candidate solution below against the PRD and the rubric.
You may read repo files to check claims (run nothing that writes). Verify evidence instead of trusting it.
Score every criterion C1..C8 from 0 to 10 with a one-line note. List blocking defects from the rubric, each with evidence and a PRD section.
List concrete improvements, most valuable first. ${rival ? "Compare against YOUR earlier rival solution and list what it does better, honestly; leave the list empty if nothing." : "rival_does_better must be an empty array."}
Set score to your own 0-100 overall estimate. Verdict: accept only when the work is ready to ship and has no blocking defect.
${prior ? `\n# Your feedback on round ${prior.n} (check whether it was addressed)\n${JSON.stringify({ blocking_defects: prior.j.blocking_defects, improvements: prior.j.improvements }, null, 2)}\n` : ""}
# Issue
${problem}
${rival ? `\n# Your rival solution\n${rival}\n` : ""}
# Candidate (round ${n})
${candidate}`;

  const out = path.join(dir, `judge-${n}.json`);
  const secs = codex(prompt, out, { schema: SCHEMA });
  const j = JSON.parse(read(out));
  j.computed_score = score(j);
  j.model = MODEL;
  j.seconds = Number(secs);
  fs.writeFileSync(out, JSON.stringify(j, null, 2));

  const accepted = j.computed_score >= ACCEPT_SCORE && j.blocking_defects.length === 0 && j.verdict !== "reject";
  const { status, best } = climb(judged(dir), n, height, accepted, (r) => `${r.j.computed_score}`);
  fs.appendFileSync(path.join(dir, "log.md"),
    `| ${n} | ${j.computed_score} | ${best} | ${j.verdict} | ${j.blocking_defects.length} | ${status} |\n`);

  console.log(`\nround ${n}  score ${j.computed_score}/100 (judge said ${j.score})  best ${best}  verdict ${j.verdict}  ${secs}s`);
  console.log(`status: ${status}\n`);
  for (const c of j.criteria) console.log(`  ${c.id} ${String(c.score).padStart(2)}  ${c.note}`);
  if (j.blocking_defects.length) {
    console.log("\nblocking:");
    for (const d of j.blocking_defects) console.log(`  - ${d.defect} [${d.prd_ref}] ${d.evidence}`);
  }
  if (j.improvements.length) { console.log("\nimprovements:"); j.improvements.forEach((s) => console.log(`  - ${s}`)); }
  if (j.rival_does_better.length) { console.log("\nrival does better:"); j.rival_does_better.forEach((s) => console.log(`  - ${s}`)); }
  console.log(`\n${j.summary}`);
  process.exit(exitCode(accepted, status));
}

// Hill-climb bookkeeping shared by both judges. hist = [{ n, j }], h = climb height (higher is better).
function climb(hist, n, h, accepted, label) {
  const prevBest = Math.max(-Infinity, ...hist.filter((r) => r.n < n).map((r) => h(r.j)));
  const bestRound = hist.reduce((a, r) => (!a || h(r.j) > h(a.j) ? r : a), null);
  const best = `${label(bestRound)} (round ${bestRound.n}${bestRound.j.blocking_defects.length ? ", blocked" : ""})`;
  let stall = 0;
  let runBest = -Infinity;
  for (const r of hist) {
    if (h(r.j) > runBest) { runBest = h(r.j); stall = 0; } else stall++;
  }
  const cur = hist.find((r) => r.n === n).j;
  const status = accepted ? "ACCEPT"
    : stall >= PLATEAU_ROUNDS ? "PLATEAU: stop, keep best, escalate"
    : hist.length >= MAX_ROUNDS ? "MAX ROUNDS: stop, keep best, escalate"
    : h(cur) > prevBest ? "IMPROVED: climb again" : "NO GAIN: revert to best, try a different move";
  return { status, best };
}
const exitCode = (accepted, status) => (accepted ? 0 : /^(PLATEAU|MAX)/.test(status) ? 20 : 10);

// ---------- UI/UX track ----------

const shotsDir = (dir, n) => path.join(dir, `shots-${n}`);
const shots = (dir, n) =>
  fs.existsSync(shotsDir(dir, n)) ? fs.readdirSync(shotsDir(dir, n)).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort() : [];

function cmdShoot(slug, round, specs) {
  const dir = issueDir(slug);
  if (!round || !specs.length) die("shoot <slug> <round> <name>=<url>[@WxH] ...");
  fs.mkdirSync(shotsDir(dir, round), { recursive: true });
  for (const spec of specs) {
    const m = spec.match(/^([a-z0-9-]+)=(.+?)(?:@(\d+)x(\d+))?$/);
    if (!m) die(`bad spec ${spec}`);
    const [, name, url, w = "1440", h = "900"] = m;
    const file = path.join(shotsDir(dir, round), `${name}-${w}x${h}.png`);
    const r = spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
      `--window-size=${w},${h}`, "--virtual-time-budget=4000", `--screenshot=${file}`, url], { encoding: "utf8", timeout: 60000 });
    if (r.status !== 0 || !fs.existsSync(file)) die(`screenshot failed for ${spec}\n${r.stderr?.slice(-800)}`);
    console.log(`  ${path.relative(ROOT, file)}`);
  }
}

function uiScore(j) {
  const all = [];
  for (const s of j.screens) {
    for (const id of UI_DIMS) {
      const c = s.scores.find((x) => x.id === id);
      if (!c) die(`ui judge omitted ${id} on ${s.name}`);
      all.push(c.score);
    }
  }
  if (!all.length) die("ui judge returned no screens");
  j.ui_min = Math.min(...all);
  j.ui_mean = Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10;
}
// Lowest score dominates, then the mean, and any blocking defect sinks the round.
const uiHeight = (j) => j.ui_min * 100 + j.ui_mean - (j.blocking_defects.length ? 10000 : 0);

function cmdUi(slug, roundArg) {
  const dir = issueDir(slug);
  const problem = read(path.join(dir, "problem.md")) || die("no problem.md");
  const all = rounds(dir);
  if (!all.length) die("no candidate-N.md yet");
  const n = roundArg ? Number(roundArg) : all.at(-1);
  const candidate = read(path.join(dir, `candidate-${n}.md`)) || die(`no candidate-${n}.md`);
  const imgs = shots(dir, n);
  if (!imgs.length) die(`no screenshots in shots-${n}/ (use: hc.mjs shoot)`);
  const prior = judged(dir, "ui-judge").filter((r) => r.n < n).at(-1);

  const prompt = `# Product context
The product is **Truefield**, a hosted, solo data visualization and storytelling web app with local (browser) and server compute modes (PRD at docs/PRD.md, read sections as needed).
Primary audiences: college students completing statistics/data-viz assignments, and professionals. Output is chart images for the user's own slides.
Design source of truth: docs/DESIGN.md, an analytical ink-on-near-white design language. Truefield adapts it and must not impersonate the brand it was derived from.

## UI/UX rubric
${read(path.join(HC, "ui-rubric.md"))}

# Your task
You are a demanding senior product designer acting as an independent judge. Another AI built the screens shown in the attached images.
Attached images, in order: ${imgs.join(", ")}. File names are <screen>-<width>x<height>.png. Group images of the same screen.
Read docs/DESIGN.md and any source files the candidate names to check tokens, components, motion code and accessibility (run nothing that writes).
For every screen, score U1..U8 from 0 to 10 with a specific one-line note naming what you saw. Do not round up: 8 means ship it.
List blocking defects from the rubric with the screen and the evidence. List concrete improvements, the ones that raise the lowest scores first, each naming the element and the fix.
Verdict: accept only if every score on every screen is at least ${UI_PASS} and nothing blocks.
${prior ? `
# Your feedback on round ${prior.n} (check whether it was addressed)
${JSON.stringify({ blocking_defects: prior.j.blocking_defects, improvements: prior.j.improvements }, null, 2)}
` : ""}
# Issue
${problem}

# Candidate (round ${n})
${candidate}`;

  const out = path.join(dir, `ui-judge-${n}.json`);
  const secs = codex(prompt, out, { schema: UI_SCHEMA, images: imgs.map((f) => path.join(shotsDir(dir, n), f)) });
  const j = JSON.parse(read(out));
  uiScore(j);
  j.model = MODEL;
  j.seconds = Number(secs);
  fs.writeFileSync(out, JSON.stringify(j, null, 2));

  const accepted = j.ui_min >= UI_PASS && j.blocking_defects.length === 0 && j.verdict !== "reject";
  const { status, best } = climb(judged(dir, "ui-judge"), n, uiHeight, accepted, (r) => `min ${r.j.ui_min} mean ${r.j.ui_mean}`);
  fs.appendFileSync(path.join(dir, "log.md"),
    `| ui ${n} | min ${j.ui_min} / mean ${j.ui_mean} | ${best} | ${j.verdict} | ${j.blocking_defects.length} | ${status} |\n`);

  console.log(`\nui round ${n}  min ${j.ui_min}/10  mean ${j.ui_mean}/10  best ${best}  verdict ${j.verdict}  ${secs}s`);
  console.log(`status: ${status}\n`);
  for (const s of j.screens) {
    console.log(`  ${s.name}`);
    for (const c of s.scores) console.log(`    ${c.id} ${String(c.score).padStart(2)}${c.score < UI_PASS ? " <" : "  "} ${c.note}`);
  }
  if (j.blocking_defects.length) {
    console.log("\nblocking:");
    for (const d of j.blocking_defects) console.log(`  - [${d.screen}] ${d.defect}: ${d.evidence}`);
  }
  if (j.improvements.length) { console.log("\nimprovements:"); j.improvements.forEach((x) => console.log(`  - ${x}`)); }
  console.log(`\n${j.summary}`);
  process.exit(exitCode(accepted, status));
}

function cmdStatus(slug) {
  const slugs = slug ? [slug] : fs.existsSync(ISSUES) ? fs.readdirSync(ISSUES).filter((s) => fs.statSync(path.join(ISSUES, s)).isDirectory()) : [];
  if (!slugs.length) return console.log("no issues yet");
  for (const s of slugs) {
    const dir = issueDir(s);
    const h = judged(dir);
    const best = h.reduce((a, r) => (!a || height(r.j) > height(a.j) ? r : a), null);
    const u = judged(dir, "ui-judge");
    const ub = u.reduce((a, r) => (!a || uiHeight(r.j) > uiHeight(a.j) ? r : a), null);
    console.log(`${s}: ${rounds(dir).length} candidates, ${h.length} judged, rival ${fs.existsSync(path.join(dir, "rival.md")) ? "yes" : "no"}, best ${best ? `round ${best.n} = ${best.j.computed_score} (${best.j.verdict})` : "-"}${u.length ? `, ui best round ${ub.n} = min ${ub.j.ui_min} mean ${ub.j.ui_mean} (${ub.j.verdict})` : ""}`);
  }
}

const [cmd, a, b, ...rest] = process.argv.slice(2);
({
  new: () => cmdNew(a, b), rival: () => cmdRival(a), judge: () => cmdJudge(a, b),
  shoot: () => cmdShoot(a, b, rest), ui: () => cmdUi(a, b), status: () => cmdStatus(a),
}[cmd] || (() => die("commands: new | rival | judge | shoot | ui | status")))();
