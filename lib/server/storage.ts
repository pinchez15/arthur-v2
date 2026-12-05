// Object storage for server mode (PRD §9: originals and derived files live in object storage, not
// Postgres). Two adapters behind one interface:
//   - S3: Supabase Storage's S3-compatible API, multipart uploads with presigned part URLs (D9).
//   - fs: local disk for development and tests (D7). Part URLs point at /api/dev-storage with a
//     short-lived HMAC token, so the browser path is identical to production.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

export interface PartGrant {
  url: string;
  headers?: Record<string, string>;
}

export interface Storage {
  kind: "s3" | "fs";
  createMultipart(key: string): Promise<string>;
  grantPart(key: string, multipartId: string, part: number, origin: string): Promise<PartGrant>;
  /** Returns the parts the store holds, so completion can verify every part arrived. */
  listParts(key: string, multipartId: string): Promise<{ part: number; etag: string; size: number }[]>;
  completeMultipart(key: string, multipartId: string, parts: { part: number; etag: string }[]): Promise<void>;
  abortMultipart(key: string, multipartId: string): Promise<void>;
  download(key: string, toFile: string): Promise<void>;
  upload(key: string, fromFile: string): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
}

let cached: Storage | null = null;
export function storage(): Storage {
  if (!cached) cached = process.env.S3_ENDPOINT ? s3Storage() : fsStorage(path.resolve(/*turbopackIgnore: true*/ process.env.ARTHUR_FS_STORAGE ?? ".data/storage"));
  return cached;
}

/** Keys are always derived on the server from ids, never from user input. */
export const keys = {
  original: (owner: string, projectId: string, sourceId: string, revision: number) => `u/${safe(owner)}/${safe(projectId)}/${safe(sourceId)}/r${revision}/original`,
  /** One folder per ingest attempt, so an attempt that loses its lease can remove exactly its own file. */
  derived: (owner: string, projectId: string, sourceId: string, attempt: string) => `u/${safe(owner)}/${safe(projectId)}/${safe(sourceId)}/${safe(attempt)}/source.duckdb`,
  project: (owner: string, projectId: string) => `u/${safe(owner)}/${safe(projectId)}/`,
};
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");

// ---------------------------------------------------------------- fs adapter (development)

const tokenSecret = () => process.env.ARTHUR_DEV_SECRET ?? "arthur-dev-only-secret";

export function signPartToken(multipartId: string, part: number, expires: number): string {
  const body = `${multipartId}.${part}.${expires}`;
  return `${body}.${createHmac("sha256", tokenSecret()).update(body).digest("base64url")}`;
}

export function verifyPartToken(token: string): { multipartId: string; part: number } | null {
  const [mid, part, exp, sig] = token.split(".");
  if (!mid || !part || !exp || !sig) return null;
  const expected = createHmac("sha256", tokenSecret()).update(`${mid}.${part}.${exp}`).digest("base64url");
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (Number(exp) < Date.now()) return null;
  if (!/^[a-f0-9]{32}$/.test(mid) || !/^\d{1,5}$/.test(part)) return null;
  return { multipartId: mid, part: Number(part) };
}

export function fsStorage(root: string): Storage & { writePart(multipartId: string, part: number, body: ReadableStream<Uint8Array> | Buffer): Promise<void> } {
  const obj = (key: string) => {
    const p = path.resolve(root, "objects", key);
    if (!p.startsWith(path.resolve(root, "objects") + path.sep)) throw new Error("bad key");
    return p;
  };
  const mpDir = (mid: string) => path.join(root, "multipart", mid);
  return {
    kind: "fs",
    async createMultipart() {
      const mid = randomBytes(16).toString("hex");
      mkdirSync(mpDir(mid), { recursive: true });
      return mid;
    },
    async grantPart(_key, mid, part, origin) {
      return { url: `${origin}/api/dev-storage?t=${encodeURIComponent(signPartToken(mid, part, Date.now() + 15 * 60_000))}` };
    },
    async writePart(mid, part, body) {
      const dir = mpDir(mid);
      statSync(dir); // throws if the upload was aborted or never created
      const tmp = path.join(dir, `${part}.partial`);
      const src = Buffer.isBuffer(body) ? Readable.from(body) : Readable.fromWeb(body as import("node:stream/web").ReadableStream);
      await pipeline(src, createWriteStream(tmp));
      renameSync(tmp, path.join(dir, String(part)));
    },
    async listParts(_key, mid) {
      return readdirSync(mpDir(mid))
        .filter((f) => /^\d+$/.test(f))
        .map((f) => ({ part: Number(f), etag: f, size: statSync(path.join(mpDir(mid), f)).size }))
        .sort((a, b) => a.part - b.part);
    },
    async completeMultipart(key, mid, parts) {
      const out = obj(key);
      mkdirSync(path.dirname(out), { recursive: true });
      const w = createWriteStream(out);
      for (const p of [...parts].sort((a, b) => a.part - b.part)) await pipeline(createReadStream(path.join(mpDir(mid), String(p.part))), w, { end: false });
      await new Promise<void>((res, rej) => w.end((e?: Error | null) => (e ? rej(e) : res())));
      rmSync(mpDir(mid), { recursive: true, force: true });
    },
    async abortMultipart(_key, mid) {
      rmSync(mpDir(mid), { recursive: true, force: true });
    },
    async download(key, to) {
      await pipeline(createReadStream(obj(key)), createWriteStream(to));
    },
    async upload(key, from) {
      mkdirSync(path.dirname(obj(key)), { recursive: true });
      await writeFile(obj(key), await readFile(from));
    },
    async removePrefix(prefix) {
      rmSync(obj(prefix.replace(/\/$/, "")), { recursive: true, force: true });
    },
  };
}

// ---------------------------------------------------------------- S3 adapter (Supabase Storage)

interface S3Config {
  endpoint: string; // e.g. https://<ref>.supabase.co/storage/v1/s3
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

const sha256hex = (d: string | Buffer) => createHash("sha256").update(d).digest("hex");
const hmac = (k: Buffer | string, d: string) => createHmac("sha256", k).update(d).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encPath = (p: string) => p.split("/").map(enc).join("/");

function signingKey(secret: string, date: string, region: string) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), "s3"), "aws4_request");
}

/** SigV4 query-string presign (UNSIGNED-PAYLOAD). Exported for the AWS reference-vector test. */
export function presign(o: { method: string; url: URL; accessKeyId: string; secretAccessKey: string; region: string; expires: number; now: Date }): string {
  const amzDate = o.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${o.region}/s3/aws4_request`;
  const q = new URLSearchParams(o.url.search);
  q.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  q.set("X-Amz-Credential", `${o.accessKeyId}/${scope}`);
  q.set("X-Amz-Date", amzDate);
  q.set("X-Amz-Expires", String(o.expires));
  q.set("X-Amz-SignedHeaders", "host");
  const canonQuery = [...q.entries()].map(([k, v]): [string, string] => [enc(k), enc(v)]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
  const canon = [o.method, encPath(o.url.pathname), canonQuery, `host:${o.url.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canon)].join("\n");
  const sig = createHmac("sha256", signingKey(o.secretAccessKey, date, o.region)).update(toSign).digest("hex");
  return `${o.url.origin}${encPath(o.url.pathname)}?${canonQuery}&X-Amz-Signature=${sig}`;
}

function s3Storage(): Storage {
  const c: S3Config = {
    endpoint: process.env.S3_ENDPOINT!.replace(/\/$/, ""),
    region: process.env.S3_REGION ?? "us-east-1",
    bucket: process.env.S3_BUCKET ?? "arthur",
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  };
  const url = (key: string, query = "") => new URL(`${c.endpoint}/${c.bucket}/${key}${query}`);
  const signed = (method: string, u: URL, expires = 900) => presign({ method, url: u, accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, region: c.region, expires, now: new Date() });
  const call = async (method: string, u: URL, body?: BodyInit, headers?: Record<string, string>) => {
    const res = await fetch(signed(method, u), { method, body, headers, duplex: body ? "half" : undefined } as RequestInit);
    if (!res.ok) throw new Error(`Storage ${method} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  const tag = (xml: string, t: string) => [...xml.matchAll(new RegExp(`<${t}>([^<]*)</${t}>`, "g"))].map((m) => m[1]!);
  return {
    kind: "s3",
    async createMultipart(key) {
      const xml = await (await call("POST", url(key, "?uploads="))).text();
      const id = tag(xml, "UploadId")[0];
      if (!id) throw new Error("Storage did not return an upload id");
      return id;
    },
    async grantPart(key, mid, part) {
      return { url: signed("PUT", url(key, `?partNumber=${part}&uploadId=${enc(mid)}`)) };
    },
    async listParts(key, mid) {
      const xml = await (await call("GET", url(key, `?uploadId=${enc(mid)}&max-parts=10000`))).text();
      const nums = tag(xml, "PartNumber");
      const etags = tag(xml, "ETag");
      const sizes = tag(xml, "Size");
      return nums.map((n, i) => ({ part: Number(n), etag: etags[i]!.replaceAll("&quot;", '"'), size: Number(sizes[i]) }));
    },
    async completeMultipart(key, mid, parts) {
      const body = `<CompleteMultipartUpload>${[...parts].sort((a, b) => a.part - b.part).map((p) => `<Part><PartNumber>${p.part}</PartNumber><ETag>${p.etag.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
      await call("POST", url(key, `?uploadId=${enc(mid)}`), body, { "content-type": "application/xml" });
    },
    async abortMultipart(key, mid) {
      await call("DELETE", url(key, `?uploadId=${enc(mid)}`)).catch(() => undefined);
    },
    async download(key, to) {
      const res = await call("GET", url(key));
      await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(to));
    },
    async upload(key, from) {
      await call("PUT", url(key), await readFile(from));
    },
    async removePrefix(prefix) {
      for (;;) {
        const xml = await (await call("GET", new URL(`${c.endpoint}/${c.bucket}?list-type=2&prefix=${enc(prefix)}`))).text();
        const ks = tag(xml, "Key");
        if (!ks.length) return;
        for (const k of ks) await call("DELETE", url(k));
      }
    },
  };
}
