// Relink replaces a source only with a file that has the same columns and types.
import { describe, expect, it } from "vitest";
import { relinkProblem } from "./import";

const c = (name: string, type = "number") => ({ name, type }) as never;

describe("relinkProblem", () => {
  it("accepts the same columns, and extra ones", () => {
    expect(relinkProblem([c("a"), c("b", "text")], [c("b", "text"), c("a")])).toBeNull();
    expect(relinkProblem([c("a")], [c("a"), c("new")])).toBeNull();
  });
  it("refuses missing columns and type changes, naming them", () => {
    const msg = relinkProblem([c("a"), c("b", "text"), c("when", "date")], [c("a", "text"), c("when", "date")])!;
    expect(msg).toMatch(/nothing was replaced/);
    expect(msg).toMatch(/no column b/);
    expect(msg).toMatch(/a \(number → text\)/);
  });
});

import { isQuotaError, roomProblem } from "./import";
describe("browser storage room", () => {
  it("lets a file through when there is room, refuses with sizes when there isn't", () => {
    expect(roomProblem(10e6, { usage: 0, quota: 1e9 })).toBeNull();
    expect(roomProblem(10e6, null)).toBeNull();
    expect(roomProblem(800e6, { usage: 500e6, quota: 1e9 })).toMatch(/about 1\.0 GB .* about 500 MB is left/);
  });
  it("recognises quota errors", () => {
    expect(isQuotaError(new DOMException("x", "QuotaExceededError"))).toBe(true);
    expect(isQuotaError(new Error("IO Error: Could not write file: No space left on device"))).toBe(true);
    expect(isQuotaError(new Error("Binder Error"))).toBe(false);
  });
});
