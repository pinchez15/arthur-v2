// Resume and relink identity read every byte: files that differ anywhere get different keys.
import { describe, expect, it } from "vitest";
import { fileKey } from "./upload";

const MiB = 1024 * 1024;
const make = (patch?: number) => {
  const b = new Uint8Array(20 * MiB).fill(97);
  if (patch !== undefined) b[patch] = 98;
  return new File([b], "same.csv", { lastModified: 1_700_000_000_000 });
};

describe("fileKey", () => {
  it("matches for identical contents and differs for a change in the middle", async () => {
    const a = await fileKey(make());
    expect(a).toMatch(/^c:[0-9a-f]{64}$/);
    expect(await fileKey(make())).toBe(a);
    // Same name, size and mtime; one byte differs 10 MiB in (where a head/tail sample can't see).
    expect(await fileKey(make(10 * MiB))).not.toBe(a);
  });
});
