import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fsStorage, presign, signPartToken, verifyPartToken } from "./storage";

describe("SigV4 presign", () => {
  it("matches the AWS documentation reference vector", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const url = presign({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      expires: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url.split("X-Amz-Signature=")[1]).toBe("aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
  });
});

describe("fs storage", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "arthur-store-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("assembles multipart parts in order and cleans up", async () => {
    const s = fsStorage(root);
    const mid = await s.createMultipart("u/a/p/s/r1/original");
    await s.writePart(mid, 2, Buffer.from("world"));
    await s.writePart(mid, 1, Buffer.from("hello "));
    const parts = await s.listParts("u/a/p/s/r1/original", mid);
    expect(parts.map((p) => p.size)).toEqual([6, 5]);
    await s.completeMultipart("u/a/p/s/r1/original", mid, parts);
    const out = path.join(root, "out.txt");
    await s.download("u/a/p/s/r1/original", out);
    expect(readFileSync(out, "utf8")).toBe("hello world");
    await expect(s.writePart(mid, 3, Buffer.from("late"))).rejects.toThrow();
  });

  it("rejects keys that escape the storage root", async () => {
    const s = fsStorage(root);
    writeFileSync(path.join(root, "f"), "x");
    await expect(s.upload("../../etc/x", path.join(root, "f"))).rejects.toThrow("bad key");
  });

  it("part tokens are signed, scoped and expire", () => {
    const mid = "a".repeat(32);
    expect(verifyPartToken(signPartToken(mid, 3, Date.now() + 1000))).toEqual({ multipartId: mid, part: 3 });
    expect(verifyPartToken(signPartToken(mid, 3, Date.now() - 1))).toBeNull();
    const t = signPartToken(mid, 3, Date.now() + 1000);
    expect(verifyPartToken(t.replace(".3.", ".4."))).toBeNull();
  });
});
