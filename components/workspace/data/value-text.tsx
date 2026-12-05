// Shows a text value with its invisible differences made visible: leading, trailing and repeated
// spaces render as a faint middle dot, so "Biology " and "Biology" don't look identical.
import { Fragment } from "react";

export function ValueText({ value }: { value: string }) {
  const parts = value.split(/(^ +| +$| {2,}|\t)/).filter((p) => p !== "");
  return (
    <>
      &ldquo;
      {parts.map((p, i) =>
        /^[ \t]+$/.test(p) && (i === 0 || i === parts.length - 1 || p.length > 1 || p === "\t") ? (
          <span key={i} className="text-mute" aria-label={`${p.length} ${p === "\t" ? "tab" : p.length === 1 ? "space" : "spaces"}`}>
            {p.replace(/ /g, "·").replace(/\t/g, "→")}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
      &rdquo;
    </>
  );
}
