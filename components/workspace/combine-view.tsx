"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Combine, Layers, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWorkspace } from "@/lib/store/workspace";
import { useDataset } from "@/lib/client/use-dataset";
import { useSql } from "@/lib/client/use-query";
import { ident } from "@/lib/query/sql";
import { TYPE_LABEL } from "@/lib/query/types";
import { newId } from "@/lib/model/schema";
import { cn, formatCount } from "@/lib/utils";
import { onRadioKeys, radioTabIndex } from "@/lib/client/radio-keys";

type JoinType = "inner" | "left" | "right" | "full";
const JOIN_TYPES: { value: JoinType; label: string; hint: string }[] = [
  { value: "left", label: "Keep all left rows", hint: "Rows with no match get blanks on the right" },
  { value: "inner", label: "Only matching rows", hint: "Rows without a match on both sides are left out" },
  { value: "right", label: "Keep all right rows", hint: "Rows with no match get blanks on the left" },
  { value: "full", label: "Keep everything", hint: "All rows from both sides" },
];

export function CombineView() {
  const [mode, setMode] = useState<"join" | "union">("join");
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[980px] px-8 py-10">
        <p className="eyebrow">Combine datasets</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-display-lg">{mode === "join" ? "Join: add columns by matching rows." : "Stack: add rows from similar files."}</h1>
          <Tabs value={mode} onValueChange={(v) => setMode(v as "join" | "union")}>
            <TabsList>
              <TabsTrigger value="join">
                <Combine /> Join
              </TabsTrigger>
              <TabsTrigger value="union">
                <Layers /> Stack
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <p className="mt-2 max-w-2xl text-body-sm text-body">The result is a new dataset. The originals and their steps stay as they are.</p>
        {mode === "join" ? <JoinForm /> : <UnionForm />}
      </div>
    </div>
  );
}

function JoinForm() {
  const project = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const setView = useWorkspace((s) => s.setView);
  const [left, setLeft] = useState(project.datasets[0]?.id);
  const [right, setRight] = useState(project.datasets[1]?.id);
  const [type, setType] = useState<JoinType>("left");
  const [keys, setKeys] = useState<{ left?: string; right?: string }[]>([{}]);
  const [renames, setRenames] = useState<Record<string, string>>({});
  const L = useDataset(left ?? "");
  const R = useDataset(right ?? "");
  const complete = left && right && left !== right && keys.every((k) => k.left && k.right) && L.data && R.data;
  const collisions = useMemo(() => (L.data && R.data ? R.data.columns.filter((c) => L.data!.columns.some((l) => l.name === c.name) && !keys.some((k) => k.right === c.name && k.left === c.name)) : []), [L.data, R.data, keys]);
  const rename = (c: string) => renames[c] ?? `${c}_${project.datasets.find((d) => d.id === right)?.name.replace(/\W+/g, "_") ?? "right"}`;
  // Key columns with the same name on both sides are still duplicated on the right; rename them too.
  const allRenames = useMemo(() => {
    if (!R.data || !L.data) return {};
    const out: Record<string, string> = {};
    for (const c of R.data.columns) if (L.data.columns.some((l) => l.name === c.name)) out[c.name] = rename(c.name);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [R.data, L.data, renames, right]);

  const on = keys.filter((k) => k.left && k.right).map((k) => `l.${ident(k.left!)} = r.${ident(k.right!)}`).join(" AND ");
  const stats = useSql(
    complete
      ? `WITH l AS (${L.data!.sql}), r AS (${R.data!.sql}) SELECT (SELECT count(*) FROM l), (SELECT count(*) FROM r),
        (SELECT count(*) FROM l WHERE EXISTS (SELECT 1 FROM r WHERE ${on})), (SELECT count(*) FROM r WHERE EXISTS (SELECT 1 FROM l WHERE ${on})),
        (SELECT count(*) FROM l JOIN r ON ${on}), (SELECT count(*) FROM l ${type === "inner" || type === "left" ? "LEFT" : "FULL"} JOIN r ON ${on})`
      : null,
  );
  const [lc, rc, lm, rm, inner, ] = (stats.data?.rows[0] ?? []).map(Number);
  const resultRows = stats.data ? (type === "inner" ? inner : type === "left" ? inner! + (lc! - lm!) : type === "right" ? inner! + (rc! - rm!) : inner! + (lc! - lm!) + (rc! - rm!)) : null;
  const fanout = stats.data && inner! > Math.max(lm!, rm!);

  const create = () => {
    if (!complete) return;
    const id = newId("ds");
    const ln = project.datasets.find((d) => d.id === left)!.name;
    const rn = project.datasets.find((d) => d.id === right)!.name;
    update(
      (p) =>
        void p.datasets.push({ id, name: `${ln} + ${rn}`, base: { kind: "join", left, right, type, on: keys as { left: string; right: string }[], rename: allRenames }, steps: [], cursor: 0, calcFields: [] }),
      { audit: { datasetId: id, action: "join", op: "join", summary: `Joined ${ln} with ${rn} (${type})`, rowsBefore: lc ?? null, rowsAfter: resultRows ?? null, reversible: false } },
    );
    toast.success("Joined dataset created");
    setView({ kind: "data", datasetId: id, tab: "profile" });
  };

  if (project.datasets.length < 2) return <NeedTwo />;
  const dsOptions = project.datasets.map((d) => ({ value: d.id, label: d.name }));
  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
      <section className="grid content-start gap-5 rounded-lg bg-canvas p-5 shadow-3">
        <div className="grid grid-cols-2 gap-4">
          <div className="grid gap-1.5">
            <Label>Left dataset</Label>
            <Select value={left} onValueChange={setLeft} options={dsOptions} />
          </div>
          <div className="grid gap-1.5">
            <Label>Right dataset</Label>
            <Select value={right} onValueChange={setRight} options={dsOptions.filter((o) => o.value !== left)} />
          </div>
        </div>
        <div className="grid gap-2">
          <Label>Match rows where</Label>
          {keys.map((k, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-2">
              <Select value={k.left} placeholder="Left column" onValueChange={(v) => setKeys((ks) => ks.map((x, j) => (j === i ? { ...x, left: v } : x)))} options={(L.data?.columns ?? []).map((c) => ({ value: c.name, label: c.name, hint: TYPE_LABEL[c.type] }))} />
              <span className="font-mono text-caption text-body">=</span>
              <Select value={k.right} placeholder="Right column" onValueChange={(v) => setKeys((ks) => ks.map((x, j) => (j === i ? { ...x, right: v } : x)))} options={(R.data?.columns ?? []).map((c) => ({ value: c.name, label: c.name, hint: TYPE_LABEL[c.type] }))} />
              <Button variant="ghost" size="icon-sm" aria-label="Remove key" disabled={keys.length === 1} onClick={() => setKeys((ks) => ks.filter((_, j) => j !== i))}>
                <X />
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setKeys((k) => [...k, {}])}>
            <Plus /> Another key
          </Button>
        </div>
        <div className="grid gap-2">
          <Label id="join-type-label">Which rows to keep</Label>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="join-type-label" onKeyDown={onRadioKeys}>
            {JOIN_TYPES.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={type === t.value} tabIndex={radioTabIndex(type === t.value)} onClick={() => setType(t.value)} className={cn("rounded-md p-3 text-left shadow-hairline transition-shadow", type === t.value ? "shadow-[0_0_0_2px_var(--color-ink)]" : "hover:shadow-[0_0_0_1px_var(--color-hairline-strong)]")}>
                <span className="block text-body-sm font-medium">{t.label}</span>
                <span className="block text-caption text-body">{t.hint}</span>
              </button>
            ))}
          </div>
        </div>
        {collisions.length > 0 && (
          <div className="grid gap-2">
            <Label>Columns on both sides: rename the right-hand copy</Label>
            {collisions.map((c) => (
              <div key={c.name} className="grid grid-cols-[140px_1fr] items-center gap-2">
                <span className="truncate font-mono text-caption">{c.name}</span>
                <Input value={rename(c.name)} onChange={(e) => setRenames((r) => ({ ...r, [c.name]: e.target.value }))} className="h-8 font-mono text-caption" />
              </div>
            ))}
          </div>
        )}
      </section>
      <aside className="grid content-start gap-4 rounded-lg bg-canvas-soft p-5 shadow-hairline">
        <p className="eyebrow">Preview</p>
        {!complete ? (
          <p className="text-body-sm text-body">Pick two datasets and the columns that match.</p>
        ) : stats.loading ? (
          <p className="flex items-center gap-2 text-body-sm text-body">
            <Loader2 className="size-4 animate-spin" /> Counting matches…
          </p>
        ) : stats.error ? (
          <p className="text-body-sm text-error-deep">{stats.error}</p>
        ) : stats.data ? (
          <motion.dl initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-[1fr_auto] gap-y-2 text-body-sm">
            <dt className="text-body">Left rows with a match</dt>
            <dd className="tabular font-mono">
              {formatCount(lm!)} / {formatCount(lc!)}
            </dd>
            <dt className="text-body">Right rows with a match</dt>
            <dd className="tabular font-mono">
              {formatCount(rm!)} / {formatCount(rc!)}
            </dd>
            <dt className="border-t border-hairline pt-2 font-medium">Rows in the result</dt>
            <dd className="tabular border-t border-hairline pt-2 font-mono font-medium">{formatCount(resultRows!)}</dd>
          </motion.dl>
        ) : null}
        {stats.data && lm! < lc! && type !== "full" && type !== "left" && <p className="text-caption text-warning-deep">{formatCount(lc! - lm!)} left rows have no match and will be left out.</p>}
        {fanout && <p className="text-caption text-warning-deep">Some rows match more than one row on the other side, so they repeat. Sums and counts can grow; check your keys.</p>}
        <Button variant="primary" disabled={!complete || !stats.data} onClick={create}>
          Create joined dataset
        </Button>
      </aside>
    </div>
  );
}

function UnionForm() {
  const project = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const setView = useWorkspace((s) => s.setView);
  const [picked, setPicked] = useState<string[]>([]);
  if (project.datasets.length < 2) return <NeedTwo />;
  const create = () => {
    const id = newId("ds");
    const names = picked.map((p) => project.datasets.find((d) => d.id === p)!.name);
    update((p) => void p.datasets.push({ id, name: names.join(" + "), base: { kind: "union", inputs: picked }, steps: [], cursor: 0, calcFields: [] }), {
      audit: { datasetId: id, action: "union", op: "union", summary: `Stacked ${names.join(", ")}`, rowsBefore: null, rowsAfter: null, reversible: false },
    });
    toast.success("Stacked dataset created");
    setView({ kind: "data", datasetId: id, tab: "profile" });
  };
  return (
    <section className="mt-8 grid gap-4 rounded-lg bg-canvas p-5 shadow-3">
      <p className="text-body-sm text-body">Pick datasets with the same columns, like one file per semester. Columns are matched by name; a column missing from one file is blank for its rows.</p>
      <ul className="grid gap-1">
        {project.datasets.map((d) => (
          <UnionRow key={d.id} id={d.id} name={d.name} checked={picked.includes(d.id)} onChange={(on) => setPicked((p) => (on ? [...p, d.id] : p.filter((x) => x !== d.id)))} />
        ))}
      </ul>
      <Button variant="primary" className="justify-self-start" disabled={picked.length < 2} onClick={create}>
        Stack {picked.length || ""} datasets
      </Button>
    </section>
  );
}

function UnionRow({ id, name, checked, onChange }: { id: string; name: string; checked: boolean; onChange: (on: boolean) => void }) {
  const ds = useDataset(id);
  return (
    <li>
      <label className="flex items-center gap-3 rounded-sm px-2 py-2 hover:bg-canvas-soft">
        <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        <span className="flex-1 text-body-sm">{name}</span>
        <span className="truncate font-mono text-caption text-body">{ds.data?.columns.map((c) => c.name).join(", ")}</span>
      </label>
    </li>
  );
}

function NeedTwo() {
  const setView = useWorkspace((s) => s.setView);
  return (
    <div className="mt-8 rounded-lg bg-canvas p-8 text-center shadow-2">
      <p className="text-body-md font-medium">You need at least two datasets.</p>
      <p className="mt-1 text-body-sm text-body">Add another file, for example the Majors lookup sample, to join with the course survey.</p>
      <Button variant="primary" className="mt-5" onClick={() => setView({ kind: "add-data" })}>
        Add data
      </Button>
    </div>
  );
}
