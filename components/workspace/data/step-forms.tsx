"use client";
// One small form per preparation step (PRD §7.3). Each returns a step draft or null when incomplete.
import { cloneElement, isValidElement, useEffect, useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { Column, ColumnType, Condition, FilterOp, Step, StepOp } from "@/lib/model/schema";
import { isNumeric, TYPE_LABEL } from "@/lib/query/types";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Draft = DistributiveOmit<Step, "id" | "at">;
type FormProps = { columns: Column[]; initialColumn?: string; onChange: (d: Draft | null) => void };

export const STEP_GROUPS: { title: string; ops: { op: StepOp; label: string; hint: string }[] }[] = [
  {
    title: "Clean values",
    ops: [
      { op: "trim", label: "Trim spaces", hint: "Remove spaces at the start and end" },
      { op: "case", label: "Change case", hint: "UPPER, lower or Title Case" },
      { op: "replace", label: "Replace values", hint: "Swap one value or text for another" },
      { op: "cluster_merge", label: "Merge similar values", hint: "Group spellings like “Bio” and “bio”" },
      { op: "fill_null", label: "Fill blanks", hint: "Put a value where cells are blank" },
    ],
  },
  {
    title: "Columns",
    ops: [
      { op: "cast", label: "Change type", hint: "Text to number, date and more" },
      { op: "rename", label: "Rename", hint: "Give a column a clearer name" },
      { op: "split", label: "Split", hint: "One column into several" },
      { op: "combine", label: "Combine", hint: "Several columns into one" },
      { op: "remove_columns", label: "Remove columns", hint: "Leave columns out" },
    ],
  },
  {
    title: "Rows",
    ops: [
      { op: "filter", label: "Filter rows", hint: "Keep rows that match conditions" },
      { op: "dedupe", label: "Remove duplicates", hint: "Drop repeated rows" },
    ],
  },
  { title: "Advanced", ops: [{ op: "sql", label: "SQL step", hint: "Write a SELECT over the previous step" }] },
];

export const OP_LABEL = Object.fromEntries(STEP_GROUPS.flatMap((g) => g.ops.map((o) => [o.op, o.label]))) as Record<StepOp, string>;

function ColumnSelect({ columns, value, onChange, filter, id }: { columns: Column[]; value?: string; onChange: (v: string) => void; filter?: (c: Column) => boolean; id?: string }) {
  return <Select id={id} value={value} onValueChange={onChange} placeholder="Choose a column" options={columns.filter(filter ?? (() => true)).map((c) => ({ value: c.name, label: c.name, hint: TYPE_LABEL[c.type] }))} />;
}

/** Labels its control: a single child gets the label's `for` id; several controls form a labelled group. */
function Field({ label, children, htmlFor, hint }: { label: string; children: React.ReactNode; htmlFor?: string; hint?: string }) {
  const auto = useId();
  const single = isValidElement<{ id?: string; "aria-describedby"?: string }>(children) ? children : null;
  const controlId = htmlFor ?? single?.props.id ?? (single ? `${auto}-c` : undefined);
  const hintId = hint ? `${auto}-h` : undefined;
  const control = single && !single.props.id && !htmlFor ? cloneElement(single, { id: controlId, "aria-describedby": hintId }) : children;
  return (
    <div className="grid gap-1.5" role={controlId ? undefined : "group"} aria-labelledby={controlId ? undefined : `${auto}-l`}>
      <Label id={`${auto}-l`} htmlFor={controlId}>
        {label}
      </Label>
      {control}
      {hint && (
        <p id={hintId} className="text-caption text-body">
          {hint}
        </p>
      )}
    </div>
  );
}

function useEmit<T>(value: T, build: (v: T) => Draft | null, onChange: (d: Draft | null) => void) {
  useEffect(() => onChange(build(value)), [JSON.stringify(value)]); // eslint-disable-line react-hooks/exhaustive-deps
}

function TrimForm({ columns, initialColumn, onChange }: FormProps) {
  const text = columns.filter((c) => c.type === "VARCHAR");
  const [sel, setSel] = useState<string[]>(initialColumn ? [initialColumn] : []);
  useEmit(sel, (s) => (s.length ? { op: "trim", columns: s } : null), onChange);
  return (
    <Field label="Columns">
      <div className="grid max-h-56 gap-1 overflow-y-auto rounded-sm p-1 shadow-hairline">
        {text.map((c) => (
          <label key={c.name} className="flex items-center gap-2 rounded-xs px-2 py-1 text-body-sm hover:bg-canvas-soft-2">
            <Checkbox checked={sel.includes(c.name)} onCheckedChange={(v) => setSel((s) => (v ? [...s, c.name] : s.filter((x) => x !== c.name)))} />
            <span className="font-mono text-caption">{c.name}</span>
          </label>
        ))}
        {text.length === 0 && <p className="p-2 text-caption text-body">No text columns.</p>}
      </div>
    </Field>
  );
}

function CaseForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ column: initialColumn, mode: "title" as "upper" | "lower" | "title" });
  useEmit(v, (x) => (x.column ? { op: "case", column: x.column, mode: x.mode } : null), onChange);
  return (
    <>
      <Field label="Column">
        <ColumnSelect columns={columns} filter={(c) => c.type === "VARCHAR"} value={v.column} onChange={(column) => set({ ...v, column })} />
      </Field>
      <Field label="Make it">
        <Select value={v.mode} onValueChange={(mode) => set({ ...v, mode: mode as typeof v.mode })} options={[{ value: "title", label: "Title Case" }, { value: "upper", label: "UPPERCASE" }, { value: "lower", label: "lowercase" }]} />
      </Field>
    </>
  );
}

function ReplaceForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ column: initialColumn, find: "", with: "", match: "exact" as "exact" | "contains" });
  useEmit(v, (x) => (x.column && x.find !== "" ? { op: "replace", column: x.column, find: x.find, with: x.with, match: x.match } : null), onChange);
  return (
    <>
      <Field label="Column">
        <ColumnSelect columns={columns} value={v.column} onChange={(column) => set({ ...v, column })} />
      </Field>
      <Field label="Match">
        <Select value={v.match} onValueChange={(match) => set({ ...v, match: match as "exact" | "contains" })} options={[{ value: "exact", label: "Whole value equals" }, { value: "contains", label: "Text contains" }]} />
      </Field>
      <Field label="Find" htmlFor="rf">
        <Input id="rf" value={v.find} onChange={(e) => set({ ...v, find: e.target.value })} className="font-mono" />
      </Field>
      <Field label="Replace with" htmlFor="rw" hint="Leave empty to remove the text.">
        <Input id="rw" value={v.with} onChange={(e) => set({ ...v, with: e.target.value })} className="font-mono" />
      </Field>
    </>
  );
}

function FillForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ column: initialColumn, value: "" });
  const col = columns.find((c) => c.name === v.column);
  useEmit(v, (x) => (x.column && x.value !== "" ? { op: "fill_null", column: x.column, value: col && isNumeric(col) && !Number.isNaN(Number(x.value)) ? Number(x.value) : x.value } : null), onChange);
  return (
    <>
      <Field label="Column">
        <ColumnSelect columns={columns} value={v.column} onChange={(column) => set({ ...v, column })} />
      </Field>
      <Field label="Fill with" htmlFor="fv" hint={col && isNumeric(col) ? "Filling numbers changes averages and sums. Say so in your write-up." : "e.g. “Unknown”, so blanks show as their own group."}>
        <Input id="fv" value={v.value} onChange={(e) => set({ ...v, value: e.target.value })} inputMode={col && isNumeric(col) ? "decimal" : undefined} />
      </Field>
    </>
  );
}

const CAST_TYPES: ColumnType[] = ["VARCHAR", "BIGINT", "DOUBLE", "BOOLEAN", "DATE", "TIMESTAMP"];
function CastForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ column: initialColumn, to: "DOUBLE" as ColumnType, format: "" });
  useEmit(v, (x) => (x.column ? { op: "cast", column: x.column, to: x.to, format: x.format || undefined } : null), onChange);
  const dated = v.to === "DATE" || v.to === "TIMESTAMP";
  return (
    <>
      <Field label="Column">
        <ColumnSelect columns={columns} value={v.column} onChange={(column) => set({ ...v, column })} />
      </Field>
      <Field label="New type" hint={v.to === "DOUBLE" || v.to === "BIGINT" ? "Currency symbols and thousands separators are removed first. Values that still aren't numbers become blank." : undefined}>
        <Select value={v.to} onValueChange={(to) => set({ ...v, to: to as ColumnType })} options={CAST_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
      </Field>
      {dated && (
        <Field label="Written as">
          <Select
            value={v.format || "auto"}
            onValueChange={(format) => set({ ...v, format: format === "auto" ? "" : format })}
            options={[
              { value: "auto", label: "Standard (2026-12-31)" },
              { value: "%d/%m/%Y", label: "Day first", hint: "31/12/2026" },
              { value: "%m/%d/%Y", label: "Month first", hint: "12/31/2026" },
              { value: "%d.%m.%Y", label: "Day first, dots", hint: "31.12.2026" },
            ]}
          />
        </Field>
      )}
    </>
  );
}

function RenameForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ column: initialColumn, to: "" });
  const clash = columns.some((c) => c.name === v.to.trim() && c.name !== v.column);
  useEmit(v, (x) => (x.column && x.to.trim() && !clash ? { op: "rename", column: x.column, to: x.to.trim() } : null), onChange);
  return (
    <>
      <Field label="Column">
        <ColumnSelect columns={columns} value={v.column} onChange={(column) => set({ ...v, column })} />
      </Field>
      <Field label="New name" htmlFor="rn" hint={clash ? "Another column already has this name." : undefined}>
        <Input id="rn" value={v.to} onChange={(e) => set({ ...v, to: e.target.value })} aria-invalid={clash} />
      </Field>
    </>
  );
}

function SplitForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ column: initialColumn, delimiter: ",", into: "part_1, part_2", keep: false });
  const into = v.into.split(",").map((s) => s.trim()).filter(Boolean);
  useEmit(v, (x) => (x.column && x.delimiter && into.length >= 2 ? { op: "split", column: x.column, delimiter: x.delimiter, into, keep: x.keep } : null), onChange);
  return (
    <>
      <Field label="Column">
        <ColumnSelect columns={columns} filter={(c) => c.type === "VARCHAR"} value={v.column} onChange={(column) => set({ ...v, column })} />
      </Field>
      <Field label="Split on" htmlFor="sd">
        <Input id="sd" value={v.delimiter} onChange={(e) => set({ ...v, delimiter: e.target.value })} className="font-mono" />
      </Field>
      <Field label="New column names" htmlFor="si" hint="Comma-separated, one per part.">
        <Input id="si" value={v.into} onChange={(e) => set({ ...v, into: e.target.value })} className="font-mono" />
      </Field>
      <label className="flex items-center justify-between text-body-sm">
        Keep the original column <Switch checked={v.keep} onCheckedChange={(keep) => set({ ...v, keep })} />
      </label>
    </>
  );
}

function CombineForm({ columns, onChange }: FormProps) {
  const [v, set] = useState({ cols: [] as string[], separator: " ", as: "", keep: true });
  useEmit(v, (x) => (x.cols.length >= 2 && x.as.trim() ? { op: "combine", columns: x.cols, separator: x.separator, as: x.as.trim(), keep: x.keep } : null), onChange);
  return (
    <>
      <Field label="Columns, in order">
        <div className="grid max-h-44 gap-1 overflow-y-auto rounded-sm p-1 shadow-hairline">
          {columns.map((c) => (
            <label key={c.name} className="flex items-center gap-2 rounded-xs px-2 py-1 text-body-sm hover:bg-canvas-soft-2">
              <Checkbox checked={v.cols.includes(c.name)} onCheckedChange={(on) => set({ ...v, cols: on ? [...v.cols, c.name] : v.cols.filter((x) => x !== c.name) })} />
              <span className="font-mono text-caption">{c.name}</span>
              {v.cols.includes(c.name) && <span className="ml-auto font-mono text-caption text-body">{v.cols.indexOf(c.name) + 1}</span>}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Separator" htmlFor="cs">
        <Input id="cs" value={v.separator} onChange={(e) => set({ ...v, separator: e.target.value })} className="font-mono" />
      </Field>
      <Field label="New column name" htmlFor="ca">
        <Input id="ca" value={v.as} onChange={(e) => set({ ...v, as: e.target.value })} />
      </Field>
      <label className="flex items-center justify-between text-body-sm">
        Keep the original columns <Switch checked={v.keep} onCheckedChange={(keep) => set({ ...v, keep })} />
      </label>
    </>
  );
}

function RemoveForm({ columns, initialColumn, onChange }: FormProps) {
  const [sel, setSel] = useState<string[]>(initialColumn ? [initialColumn] : []);
  useEmit(sel, (s) => (s.length && s.length < columns.length ? { op: "remove_columns", columns: s } : null), onChange);
  return (
    <Field label="Columns to remove" hint="Removed columns are left out of this dataset only. They stay in the original file.">
      <div className="grid max-h-56 gap-1 overflow-y-auto rounded-sm p-1 shadow-hairline">
        {columns.map((c) => (
          <label key={c.name} className="flex items-center gap-2 rounded-xs px-2 py-1 text-body-sm hover:bg-canvas-soft-2">
            <Checkbox checked={sel.includes(c.name)} onCheckedChange={(v) => setSel((s) => (v ? [...s, c.name] : s.filter((x) => x !== c.name)))} />
            <span className="font-mono text-caption">{c.name}</span>
          </label>
        ))}
      </div>
    </Field>
  );
}

const OPS: { value: FilterOp; label: string; needs: "one" | "two" | "list" | "none" }[] = [
  { value: "=", label: "equals", needs: "one" },
  { value: "!=", label: "does not equal", needs: "one" },
  { value: ">", label: "is greater than", needs: "one" },
  { value: ">=", label: "is at least", needs: "one" },
  { value: "<", label: "is less than", needs: "one" },
  { value: "<=", label: "is at most", needs: "one" },
  { value: "between", label: "is between", needs: "two" },
  { value: "contains", label: "contains", needs: "one" },
  { value: "not_contains", label: "does not contain", needs: "one" },
  { value: "starts_with", label: "starts with", needs: "one" },
  { value: "in", label: "is one of", needs: "list" },
  { value: "not_in", label: "is not one of", needs: "list" },
  { value: "is_null", label: "is blank", needs: "none" },
  { value: "not_null", label: "is not blank", needs: "none" },
];

type Cond = { column?: string; op: FilterOp; value: string; value2: string };
function FilterForm({ columns, initialColumn, onChange }: FormProps) {
  const [v, set] = useState({ combine: "and" as "and" | "or", conds: [{ column: initialColumn, op: "=" as FilterOp, value: "", value2: "" }] as Cond[] });
  const build = (c: Cond): Condition | null => {
    const col = columns.find((x) => x.name === c.column);
    if (!col) return null;
    const meta = OPS.find((o) => o.value === c.op)!;
    const conv = (s: string) => (isNumeric(col) && s.trim() !== "" && !Number.isNaN(Number(s)) ? Number(s) : s);
    if (meta.needs === "none") return { column: col.name, op: c.op };
    if (meta.needs === "list") {
      const values = c.value.split(",").map((s) => s.trim()).filter(Boolean).map(conv);
      return values.length ? { column: col.name, op: c.op, values } : null;
    }
    if (c.value === "") return null;
    if (meta.needs === "two") return c.value2 === "" ? null : { column: col.name, op: c.op, value: conv(c.value), value2: conv(c.value2) as string | number };
    return { column: col.name, op: c.op, value: conv(c.value) };
  };
  useEmit(v, (x) => {
    const conditions = x.conds.map(build);
    return conditions.every(Boolean) ? { op: "filter", conditions: conditions as Condition[], combine: x.combine } : null;
  }, onChange);
  const patch = (i: number, p: Partial<Cond>) => set({ ...v, conds: v.conds.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  return (
    <>
      <p className="text-caption text-body">Rows that don&rsquo;t match are left out of this dataset. The original file keeps them.</p>
      {v.conds.map((c, i) => {
        const meta = OPS.find((o) => o.value === c.op)!;
        return (
          <div key={i} className="grid gap-2 rounded-md bg-canvas-soft p-3 shadow-hairline">
            <div className="flex items-center justify-between">
              <span className="font-mono text-caption text-body">{i === 0 ? "Keep rows where" : v.combine === "and" ? "and" : "or"}</span>
              {v.conds.length > 1 && (
                <Button variant="ghost" size="icon-sm" aria-label="Remove condition" onClick={() => set({ ...v, conds: v.conds.filter((_, j) => j !== i) })}>
                  <X />
                </Button>
              )}
            </div>
            <ColumnSelect columns={columns} value={c.column} onChange={(column) => patch(i, { column })} />
            <Select value={c.op} onValueChange={(op) => patch(i, { op: op as FilterOp })} options={OPS.map((o) => ({ value: o.value, label: o.label }))} />
            {meta.needs !== "none" && <Input aria-label="Value" placeholder={meta.needs === "list" ? "Values, comma-separated" : "Value"} value={c.value} onChange={(e) => patch(i, { value: e.target.value })} />}
            {meta.needs === "two" && <Input aria-label="Upper value" placeholder="and" value={c.value2} onChange={(e) => patch(i, { value2: e.target.value })} />}
          </div>
        );
      })}
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => set({ ...v, conds: [...v.conds, { column: undefined, op: "=", value: "", value2: "" }] })}>
          <Plus /> Condition
        </Button>
        {v.conds.length > 1 && <Select size="sm" className="w-auto" value={v.combine} onValueChange={(combine) => set({ ...v, combine: combine as "and" | "or" })} options={[{ value: "and", label: "All must match" }, { value: "or", label: "Any can match" }]} />}
      </div>
    </>
  );
}

function DedupeForm({ columns, onChange }: FormProps) {
  const [v, set] = useState({ keys: [] as string[], keep: "first" as "first" | "last" });
  useEmit(v, (x) => ({ op: "dedupe", keys: x.keys, keep: x.keep }), onChange);
  return (
    <>
      <Field label="Rows count as duplicates when" hint={v.keys.length ? `These ${v.keys.length} columns match.` : "Every column matches (exact duplicates)."}>
        <div className="grid max-h-48 gap-1 overflow-y-auto rounded-sm p-1 shadow-hairline">
          {columns.map((c) => (
            <label key={c.name} className="flex items-center gap-2 rounded-xs px-2 py-1 text-body-sm hover:bg-canvas-soft-2">
              <Checkbox checked={v.keys.includes(c.name)} onCheckedChange={(on) => set({ ...v, keys: on ? [...v.keys, c.name] : v.keys.filter((x) => x !== c.name) })} />
              <span className="font-mono text-caption">{c.name}</span>
            </label>
          ))}
        </div>
      </Field>
      <Field label="Keep">
        <Select value={v.keep} onValueChange={(keep) => set({ ...v, keep: keep as "first" | "last" })} options={[{ value: "first", label: "The first one in file order" }, { value: "last", label: "The last one in file order" }]} />
      </Field>
    </>
  );
}

export function StepForm({ op, ...p }: FormProps & { op: StepOp }) {
  switch (op) {
    case "trim":
      return <TrimForm {...p} />;
    case "case":
      return <CaseForm {...p} />;
    case "replace":
      return <ReplaceForm {...p} />;
    case "fill_null":
      return <FillForm {...p} />;
    case "cast":
      return <CastForm {...p} />;
    case "rename":
      return <RenameForm {...p} />;
    case "split":
      return <SplitForm {...p} />;
    case "combine":
      return <CombineForm {...p} />;
    case "remove_columns":
      return <RemoveForm {...p} />;
    case "filter":
      return <FilterForm {...p} />;
    case "dedupe":
      return <DedupeForm {...p} />;
    default:
      return null;
  }
}
