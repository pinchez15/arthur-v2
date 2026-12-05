#!/usr/bin/env node
// Deterministic synthetic samples for practising cleaning and joins. Seeded PRNG; no real people.
import { writeFileSync } from "node:fs";
let s = 20261204;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const majors = [
  ["Biology", "Science", "Life Sciences"],
  ["Computer Science", "Engineering", "Computing"],
  ["Economics", "Social Sciences", "Economics"],
  ["Mathematics", "Science", "Mathematical Sciences"],
  ["Psychology", "Social Sciences", "Psychology"],
  ["English", "Humanities", "English"],
  ["Statistics", "Science", "Mathematical Sciences"],
];
const variants = { Biology: ["Biology", "biology", "Biology ", "Bio logy"], "Computer Science": ["Computer Science", "computer science", "Comp Sci", "Computer  Science"], Psychology: ["Psychology", "psychology", "Pyschology"] };
const rows = [["response_id", "submitted", "major", "year", "hours_studied", "attendance_pct", "exam_score", "textbook_cost", "satisfaction"]];
for (let i = 1; i <= 240; i++) {
  const [m] = pick(majors);
  const majorText = variants[m] && rnd() < 0.35 ? pick(variants[m]) : m;
  const year = pick(["1", "2", "3", "4"]);
  const hours = Math.round((2 + rnd() * 14) * 2) / 2;
  const att = Math.min(100, Math.round(55 + rnd() * 45));
  const score = Math.max(20, Math.min(100, Math.round(35 + hours * 2.6 + (att - 55) * 0.35 + (rnd() - 0.5) * 22)));
  const d = new Date(Date.UTC(2026, 8, 1) + Math.floor(rnd() * 90) * 86400000);
  const dd = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  const cost = rnd() < 0.1 ? "N/A" : `$${(20 + rnd() * 180).toFixed(2)}`;
  const sat = rnd() < 0.06 ? "-" : String(1 + Math.floor(rnd() * 5));
  rows.push([`R${String(i).padStart(4, "0")}`, dd, majorText, year, rnd() < 0.05 ? "" : String(hours), String(att), String(score), cost, sat]);
  if (rnd() < 0.04) rows.push([...rows[rows.length - 1]]); // duplicate submission
}
const csv = (r) => r.map((x) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(",");
writeFileSync("public/samples/course_survey.csv", rows.map(csv).join("\n") + "\n");
writeFileSync("public/samples/majors.csv", [["major", "school", "department"], ...majors].map(csv).join("\n") + "\n");
console.log(`course_survey: ${rows.length - 1} rows`);
