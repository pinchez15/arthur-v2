// Node resolve hook so server-side TypeScript runs under Node's type stripping without a build:
// maps the "@/..." alias to the repo root and adds the .ts/.tsx/index.ts extensions Next lets code omit.
import { existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXTS = [".ts", ".tsx", "/index.ts", "/index.tsx"];

function complete(file) {
  if (existsSync(file) && statSync(file).isFile()) return file;
  for (const e of EXTS) if (existsSync(file + e)) return file + e;
  return null;
}

export async function resolve(specifier, context, next) {
  let file = null;
  if (specifier.startsWith("@/")) file = complete(path.join(root, specifier.slice(2)));
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    file = complete(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
  }
  return file ? next(pathToFileURL(file).href, context) : next(specifier, context);
}
