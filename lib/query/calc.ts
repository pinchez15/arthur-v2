// Calculated-field formulas (PRD §7.5). A small, safe grammar compiled to DuckDB SQL.
// Formulas never reach SQL as raw text: every field is checked and every function is allowlisted.
//
//   [Total sales] / [Units]          IF([score] >= 90, "A", "B")        YEAR([enrolled])
//   SUM([fee]) / COUNT([id])         ROUND(AVG([score]), 1)             UPPER(TRIM([name]))
import type { Column, ColumnType } from "@/lib/model/schema";
import { ident, str } from "./sql";

export class FormulaError extends Error {
  constructor(
    message: string,
    public at: number,
  ) {
    super(message);
  }
}

type Tok =
  | { k: "num"; v: string; at: number }
  | { k: "str"; v: string; at: number }
  | { k: "field"; v: string; at: number }
  | { k: "word"; v: string; at: number }
  | { k: "op"; v: string; at: number }
  | { k: "eof"; at: number };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const at = i;
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new FormulaError("Invalid number", at);
      out.push({ k: "num", v: m[0], at });
      i += m[0].length;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      let v = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < src.length) j++;
        v += src[j];
        j++;
      }
      if (j >= src.length) throw new FormulaError("Text is missing its closing quote", at);
      out.push({ k: "str", v, at });
      i = j + 1;
    } else if (c === "[") {
      const j = src.indexOf("]", i);
      if (j < 0) throw new FormulaError("Field name is missing its closing ]", at);
      out.push({ k: "field", v: src.slice(i + 1, j), at });
      i = j + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ k: "word", v: m[0], at });
      i += m[0].length;
    } else {
      const two = src.slice(i, i + 2);
      if (["<=", ">=", "!=", "<>", "=="].includes(two)) {
        out.push({ k: "op", v: two === "==" ? "=" : two === "<>" ? "!=" : two, at });
        i += 2;
      } else if ("+-*/%(),<>=&".includes(c)) {
        out.push({ k: "op", v: c, at });
        i++;
      } else throw new FormulaError(`Unexpected character "${c}"`, at);
    }
  }
  out.push({ k: "eof", at: src.length });
  return out;
}

export interface Compiled {
  sql: string;
  type: ColumnType;
  aggregate: boolean;
  fields: string[];
}

type Fn = {
  min: number;
  max: number;
  agg?: boolean;
  type: ColumnType | "arg0" | "arg1";
  sql: (a: Compiled[]) => string;
};

const DATE_UNITS = new Set(["year", "quarter", "month", "week", "day", "hour", "minute"]);
const unitArg = (a: Compiled, fn: string) => {
  const m = /^'([a-z]+)'$/.exec(a.sql);
  if (!m || !DATE_UNITS.has(m[1]!)) throw new FormulaError(`${fn} needs a unit like "month" as its first input`, 0);
  return m[1]!;
};

const FUNCS: Record<string, Fn> = {
  IF: { min: 3, max: 3, type: "arg1", sql: ([c, a, b]) => `CASE WHEN ${c!.sql} THEN ${a!.sql} ELSE ${b!.sql} END` },
  IFNULL: { min: 2, max: 2, type: "arg0", sql: ([a, b]) => `coalesce(${a!.sql}, ${b!.sql})` },
  COALESCE: { min: 2, max: 8, type: "arg0", sql: (a) => `coalesce(${a.map((x) => x.sql).join(", ")})` },
  ISNULL: { min: 1, max: 1, type: "BOOLEAN", sql: ([a]) => `(${a!.sql} IS NULL)` },
  ROUND: { min: 1, max: 2, type: "DOUBLE", sql: ([a, d]) => `round(${a!.sql}, ${d ? `CAST(${d.sql} AS INTEGER)` : "0"})` },
  ABS: { min: 1, max: 1, type: "arg0", sql: ([a]) => `abs(${a!.sql})` },
  FLOOR: { min: 1, max: 1, type: "DOUBLE", sql: ([a]) => `floor(${a!.sql})` },
  CEIL: { min: 1, max: 1, type: "DOUBLE", sql: ([a]) => `ceil(${a!.sql})` },
  SQRT: { min: 1, max: 1, type: "DOUBLE", sql: ([a]) => `CASE WHEN ${a!.sql} >= 0 THEN sqrt(${a!.sql}) END` },
  LN: { min: 1, max: 1, type: "DOUBLE", sql: ([a]) => `CASE WHEN ${a!.sql} > 0 THEN ln(${a!.sql}) END` },
  LOG10: { min: 1, max: 1, type: "DOUBLE", sql: ([a]) => `CASE WHEN ${a!.sql} > 0 THEN log10(${a!.sql}) END` },
  EXP: { min: 1, max: 1, type: "DOUBLE", sql: ([a]) => `exp(${a!.sql})` },
  POWER: { min: 2, max: 2, type: "DOUBLE", sql: ([a, b]) => `pow(${a!.sql}, ${b!.sql})` },
  UPPER: { min: 1, max: 1, type: "VARCHAR", sql: ([a]) => `upper(CAST(${a!.sql} AS VARCHAR))` },
  LOWER: { min: 1, max: 1, type: "VARCHAR", sql: ([a]) => `lower(CAST(${a!.sql} AS VARCHAR))` },
  TRIM: { min: 1, max: 1, type: "VARCHAR", sql: ([a]) => `trim(CAST(${a!.sql} AS VARCHAR))` },
  LENGTH: { min: 1, max: 1, type: "BIGINT", sql: ([a]) => `length(CAST(${a!.sql} AS VARCHAR))` },
  LEFT: { min: 2, max: 2, type: "VARCHAR", sql: ([a, n]) => `left(CAST(${a!.sql} AS VARCHAR), CAST(${n!.sql} AS INTEGER))` },
  RIGHT: { min: 2, max: 2, type: "VARCHAR", sql: ([a, n]) => `right(CAST(${a!.sql} AS VARCHAR), CAST(${n!.sql} AS INTEGER))` },
  CONTAINS: { min: 2, max: 2, type: "BOOLEAN", sql: ([a, b]) => `contains(CAST(${a!.sql} AS VARCHAR), CAST(${b!.sql} AS VARCHAR))` },
  REPLACE: { min: 3, max: 3, type: "VARCHAR", sql: ([a, b, c]) => `replace(CAST(${a!.sql} AS VARCHAR), CAST(${b!.sql} AS VARCHAR), CAST(${c!.sql} AS VARCHAR))` },
  CONCAT: { min: 2, max: 8, type: "VARCHAR", sql: (a) => `concat(${a.map((x) => x.sql).join(", ")})` },
  YEAR: { min: 1, max: 1, type: "BIGINT", sql: ([a]) => `year(${a!.sql})` },
  QUARTER: { min: 1, max: 1, type: "BIGINT", sql: ([a]) => `quarter(${a!.sql})` },
  MONTH: { min: 1, max: 1, type: "BIGINT", sql: ([a]) => `month(${a!.sql})` },
  WEEK: { min: 1, max: 1, type: "BIGINT", sql: ([a]) => `week(${a!.sql})` },
  DAY: { min: 1, max: 1, type: "BIGINT", sql: ([a]) => `day(${a!.sql})` },
  WEEKDAY: { min: 1, max: 1, type: "VARCHAR", sql: ([a]) => `dayname(${a!.sql})` },
  DATETRUNC: { min: 2, max: 2, type: "DATE", sql: ([u, d]) => `CAST(date_trunc('${unitArg(u!, "DATETRUNC")}', ${d!.sql}) AS DATE)` },
  DATEDIFF: { min: 3, max: 3, type: "BIGINT", sql: ([u, a, b]) => `date_diff('${unitArg(u!, "DATEDIFF")}', ${a!.sql}, ${b!.sql})` },
  TODAY: { min: 0, max: 0, type: "DATE", sql: () => "current_date" },
  SUM: { min: 1, max: 1, agg: true, type: "DOUBLE", sql: ([a]) => `sum(${a!.sql})` },
  AVG: { min: 1, max: 1, agg: true, type: "DOUBLE", sql: ([a]) => `avg(${a!.sql})` },
  MEDIAN: { min: 1, max: 1, agg: true, type: "DOUBLE", sql: ([a]) => `median(${a!.sql})` },
  MIN: { min: 1, max: 1, agg: true, type: "arg0", sql: ([a]) => `min(${a!.sql})` },
  MAX: { min: 1, max: 1, agg: true, type: "arg0", sql: ([a]) => `max(${a!.sql})` },
  COUNT: { min: 1, max: 1, agg: true, type: "BIGINT", sql: ([a]) => `count(${a!.sql})` },
  COUNTD: { min: 1, max: 1, agg: true, type: "BIGINT", sql: ([a]) => `count(DISTINCT ${a!.sql})` },
  STDEV: { min: 1, max: 1, agg: true, type: "DOUBLE", sql: ([a]) => `stddev_samp(${a!.sql})` },
};

export const FUNCTION_NAMES = Object.keys(FUNCS);

export function compileFormula(src: string, columns: Column[]): Compiled {
  if (src.length > 2000) throw new FormulaError("Formulas are limited to 2,000 characters", 0);
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p]!;
  const next = () => toks[p++]!;
  const fields = new Set<string>();
  const isOp = (v: string) => peek().k === "op" && (peek() as { v: string }).v === v;
  const isWord = (v: string) => peek().k === "word" && (peek() as { v: string }).v.toUpperCase() === v;
  const expectOp = (v: string) => {
    if (!isOp(v)) throw new FormulaError(`Expected "${v}"`, peek().at);
    next();
  };

  const field = (name: string, at: number): Compiled => {
    const col = columns.find((c) => c.name === name) ?? columns.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!col) throw new FormulaError(`There is no field named "${name}"`, at);
    fields.add(col.name);
    return { sql: ident(col.name), type: col.type, aggregate: false, fields: [col.name] };
  };
  const num = (t: ColumnType) => t === "BIGINT" || t === "DOUBLE";

  function primary(): Compiled {
    const t = next();
    if (t.k === "num") return { sql: t.v, type: t.v.includes(".") || /e/i.test(t.v) ? "DOUBLE" : "BIGINT", aggregate: false, fields: [] };
    if (t.k === "str") return { sql: str(t.v), type: "VARCHAR", aggregate: false, fields: [] };
    if (t.k === "field") return field(t.v, t.at);
    if (t.k === "op" && t.v === "(") {
      const e = or();
      expectOp(")");
      return { ...e, sql: `(${e.sql})` };
    }
    if (t.k === "word") {
      const w = t.v.toUpperCase();
      if (w === "TRUE" || w === "FALSE") return { sql: w, type: "BOOLEAN", aggregate: false, fields: [] };
      if (w === "NULL") return { sql: "NULL", type: "OTHER", aggregate: false, fields: [] };
      if (isOp("(")) {
        const fn = FUNCS[w];
        if (!fn) throw new FormulaError(`Unknown function ${t.v}. Try one of: ${FUNCTION_NAMES.slice(0, 8).join(", ")}…`, t.at);
        next();
        const args: Compiled[] = [];
        if (!isOp(")")) {
          args.push(or());
          while (isOp(",")) {
            next();
            args.push(or());
          }
        }
        expectOp(")");
        if (args.length < fn.min || args.length > fn.max)
          throw new FormulaError(`${w} takes ${fn.min === fn.max ? fn.min : `${fn.min}–${fn.max}`} input${fn.max === 1 ? "" : "s"}`, t.at);
        if (fn.agg && args.some((a) => a.aggregate)) throw new FormulaError(`${w} can't contain another summary like SUM or AVG`, t.at);
        const type = fn.type === "arg0" ? args[0]!.type : fn.type === "arg1" ? args[1]!.type : fn.type;
        return { sql: fn.sql(args), type, aggregate: !!fn.agg || args.some((a) => a.aggregate), fields: args.flatMap((a) => a.fields) };
      }
      return field(t.v, t.at);
    }
    throw new FormulaError(t.k === "eof" ? "The formula ends too early" : "Unexpected symbol", t.at);
  }
  function unary(): Compiled {
    if (isOp("-")) {
      next();
      const e = unary();
      return { ...e, sql: `(-${e.sql})` };
    }
    return primary();
  }
  function binary(sub: () => Compiled, ops: string[], type: (a: Compiled, b: Compiled, op: string) => ColumnType, sqlOp?: (op: string, a: string, b: string) => string) {
    return (): Compiled => {
      let a = sub();
      while (peek().k === "op" && ops.includes((peek() as { v: string }).v)) {
        const op = (next() as { v: string }).v;
        const b = sub();
        a = {
          sql: sqlOp ? sqlOp(op, a.sql, b.sql) : `(${a.sql} ${op} ${b.sql})`,
          type: type(a, b, op),
          aggregate: a.aggregate || b.aggregate,
          fields: [...a.fields, ...b.fields],
        };
      }
      return a;
    };
  }
  const mul = binary(unary, ["*", "/", "%"], (a, b, op) => (op === "/" || a.type === "DOUBLE" || b.type === "DOUBLE" ? "DOUBLE" : "BIGINT"), (op, a, b) =>
    op === "/" ? `(${a} / nullif(${b}, 0))` : `(${a} ${op} ${b})`,
  );
  const add = binary(mul, ["+", "-", "&"], (a, b, op) => (op === "&" ? "VARCHAR" : num(a.type) && num(b.type) ? (a.type === "DOUBLE" || b.type === "DOUBLE" ? "DOUBLE" : "BIGINT") : a.type), (op, a, b) =>
    op === "&" ? `concat(${a}, ${b})` : `(${a} ${op} ${b})`,
  );
  const cmp = binary(add, ["=", "!=", "<", "<=", ">", ">="], () => "BOOLEAN");
  function not(): Compiled {
    if (isWord("NOT")) {
      next();
      const e = not();
      return { ...e, sql: `(NOT ${e.sql})`, type: "BOOLEAN" };
    }
    return cmp();
  }
  function logic(sub: () => Compiled, word: string) {
    return (): Compiled => {
      let a = sub();
      while (isWord(word)) {
        next();
        const b = sub();
        a = { sql: `(${a.sql} ${word} ${b.sql})`, type: "BOOLEAN", aggregate: a.aggregate || b.aggregate, fields: [...a.fields, ...b.fields] };
      }
      return a;
    };
  }
  const and = logic(not, "AND");
  const or = logic(and, "OR");

  const result = or();
  if (peek().k !== "eof") throw new FormulaError("Unexpected text after the formula", peek().at);
  return { ...result, fields: [...fields] };
}
