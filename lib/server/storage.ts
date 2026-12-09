// Object storage for server mode (PRD §9: originals and derived files live in object storage, not
// Postgres). Two adapters behind one interface:
//   - S3: Supabase Storage's S3-compatible API, multipart uploads with presigned part URLs (D9).
//   - fs: local disk for development and tests (D7). Part URLs point at /api/dev-storage with a
//     short-lived HMAC token, so the browser path is identical to production.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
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
  /** A grant for exactly `size` bytes: storage rejects a part of any other length. */
  grantPart(key: string, multipartId: string, part: number, origin: string, size: number): Promise<PartGrant>;
  /** Returns the parts the store holds, so completion can verify every part arrived. */
  listParts(key: string, multipartId: string): Promise<{ part: number; etag: string; size: number }[]>;
  completeMultipart(key: string, multipartId: string, parts: { part: number; etag: string }[]): Promise<void>;
  abortMultipart(key: string, multipartId: string): Promise<void>;
  download(key: string, toFile: string, signal?: AbortSignal): Promise<void>;
  upload(key: string, fromFile: string): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
  /**
   * Aborts every in-progress multipart upload whose key is under `prefix`, found by asking storage
   * (not from Truefield's records), so an upload whose id was never recorded is still cleaned up.
   */
  abortUploadsUnder(prefix: string): Promise<number>;
  /**
   * Something the analysis engine can read directly, for `seconds`: a local path (filesystem
   * storage) or a signed link to this one object that answers HEAD and ranged GET (Supabase).
   * It carries no credential beyond that object.
   */
  readUrl(key: string, seconds: number): Promise<string>;
  /** Whether an object exists (a completed multipart upload, for example). */
  exists(key: string): Promise<boolean>;
  /** A short-lived link that downloads `key` as `fileName`. */
  grantDownload(key: string, origin: string, fileName: string): Promise<string>;
}

const DOWNLOAD_TTL_MS = 15 * 60_000;

export function signDownloadToken(key: string, fileName: string, expires: number): string {
  const body = `${Buffer.from(key).toString("base64url")}.${Buffer.from(fileName).toString("base64url")}.${expires}`;
  return `${body}.${createHmac("sha256", tokenSecret()).update(`dl.${body}`).digest("base64url")}`;
}

export function verifyDownloadToken(token: string): { key: string; fileName: string } | null {
  const [k, f, exp, sig] = token.split(".");
  if (!k || !f || !exp || !sig) return null;
  const expected = createHmac("sha256", tokenSecret()).update(`dl.${k}.${f}.${exp}`).digest("base64url");
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (Number(exp) < Date.now()) return null;
  const key = Buffer.from(k, "base64url").toString();
  if (!key.startsWith("u/") || key.includes("..")) return null;
  return { key, fileName: Buffer.from(f, "base64url").toString() };
}

export class PartSizeError extends Error {
  constructor() {
    super("This part isn't the size the upload expects.");
  }
}

let cached: Storage | null = null;
export function storage(): Storage {
  if (!cached) cached = process.env.S3_ENDPOINT ? s3Storage() : fsStorage(path.resolve(/*turbopackIgnore: true*/ process.env.TRUEFIELD_FS_STORAGE ?? ".data/storage"));
  return cached;
}

/** Keys are always derived on the server from ids, never from user input. */
export const keys = {
  original: (owner: string, projectId: string, sourceId: string, revision: number) => `u/${safe(owner)}/${safe(projectId)}/${safe(sourceId)}/r${revision}/original`,
  /** One folder per ingest attempt, so an attempt that loses its lease can remove exactly its own file. */
  derived: (owner: string, projectId: string, sourceId: string, attempt: string) => `u/${safe(owner)}/${safe(projectId)}/${safe(sourceId)}/${safe(attempt)}/derived.parquet`,
  project: (owner: string, projectId: string) => `u/${safe(owner)}/${safe(projectId)}/`,
};
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");

// ---------------------------------------------------------------- fs adapter (development)

const tokenSecret = () => process.env.TRUEFIELD_DEV_SECRET ?? "truefield-dev-only-secret";

export function signPartToken(multipartId: string, part: number, expires: number, size: number): string {
  const body = `${multipartId}.${part}.${size}.${expires}`;
  return `${body}.${createHmac("sha256", tokenSecret()).update(body).digest("base64url")}`;
}

export function verifyPartToken(token: string): { multipartId: string; part: number; size: number } | null {
  const [mid, part, size, exp, sig] = token.split(".");
  if (!mid || !part || !size || !exp || !sig) return null;
  const expected = createHmac("sha256", tokenSecret()).update(`${mid}.${part}.${size}.${exp}`).digest("base64url");
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (Number(exp) < Date.now()) return null;
  if (!/^[a-f0-9]{32}$/.test(mid) || !/^\d{1,5}$/.test(part) || !/^\d{1,12}$/.test(size)) return null;
  return { multipartId: mid, part: Number(part), size: Number(size) };
}

export function fsStorage(root: string): Storage & { writePart(multipartId: string, part: number, body: ReadableStream<Uint8Array> | Buffer, expectedSize?: number): Promise<void>; pathFor(key: string): string } {
  const obj = (key: string) => {
    const p = path.resolve(root, "objects", key);
    if (!p.startsWith(path.resolve(root, "objects") + path.sep)) throw new Error("bad key");
    return p;
  };
  const mpDir = (mid: string) => path.join(root, "multipart", mid);
  return {
    kind: "fs",
    async createMultipart(key) {
      const mid = randomBytes(16).toString("hex");
      mkdirSync(mpDir(mid), { recursive: true });
      // Like S3's ListMultipartUploads: the key is recorded with the upload, so a prefix sweep finds it.
      await writeFile(path.join(mpDir(mid), ".key"), key);
      return mid;
    },
    async abortUploadsUnder(prefix) {
      const dir = path.join(root, "multipart");
      if (!existsSync(dir)) return 0;
      let n = 0;
      for (const mid of readdirSync(dir)) {
        const k = await readFile(path.join(dir, mid, ".key"), "utf8").catch(() => "");
        if (k.startsWith(prefix)) {
          rmSync(path.join(dir, mid), { recursive: true, force: true });
          n++;
        }
      }
      return n;
    },
    async exists(key) {
      return existsSync(obj(key));
    },
    async readUrl(key) {
      if (!existsSync(obj(key))) throw new Error("Stored file not found");
      return obj(key);
    },
    async grantPart(_key, mid, part, origin, size) {
      return { url: `${origin}/api/dev-storage?t=${encodeURIComponent(signPartToken(mid, part, Date.now() + 15 * 60_000, size))}` };
    },
    async writePart(mid, part, body, expectedSize?: number) {
      const dir = mpDir(mid);
      statSync(dir); // throws if the upload was aborted or never created
      const tmp = path.join(dir, `${part}.partial`);
      const src = Buffer.isBuffer(body) ? Readable.from(body) : Readable.fromWeb(body as import("node:stream/web").ReadableStream);
      // Like a signed content-length on S3: a part of any other length is refused.
      let bytes = 0;
      const { Transform } = await import("node:stream");
      const count = new Transform({
        transform(chunk: Buffer, _e, cb) {
          bytes += chunk.length;
          if (expectedSize !== undefined && bytes > expectedSize) return cb(new PartSizeError());
          cb(null, chunk);
        },
      });
      try {
        await pipeline(src, count, createWriteStream(tmp));
        if (expectedSize !== undefined && bytes !== expectedSize) throw new PartSizeError();
      } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
      }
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
    async download(key, to, signal) {
      await pipeline(createReadStream(obj(key)), createWriteStream(to), { signal });
    },
    async upload(key, from) {
      mkdirSync(path.dirname(obj(key)), { recursive: true });
      await pipeline(createReadStream(from), createWriteStream(obj(key)));
    },
    async removePrefix(prefix) {
      rmSync(obj(prefix.replace(/\/$/, "")), { recursive: true, force: true });
    },
    async grantDownload(key, origin, fileName) {
      return `${origin}/api/dev-storage?d=${encodeURIComponent(signDownloadToken(key, fileName, Date.now() + DOWNLOAD_TTL_MS))}`;
    },
    /** Development only: the path a verified download token points at. */
    pathFor(key: string) {
      return obj(key);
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
  /** Supabase Storage's S3 session-token mode: access key = project ref, secret = anon key, token = service JWT. */
  sessionToken?: string;
}

const sha256hex = (d: string | Buffer) => createHash("sha256").update(d).digest("hex");
const hmac = (k: Buffer | string, d: string) => createHmac("sha256", k).update(d).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encPath = (p: string) => p.split("/").map(enc).join("/");

function signingKey(secret: string, date: string, region: string) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), "s3"), "aws4_request");
}

/** SigV4 query-string presign (UNSIGNED-PAYLOAD). Exported for the AWS reference-vector test. */
export function presign(o: { method: string; url: URL; accessKeyId: string; secretAccessKey: string; region: string; expires: number; now: Date; headers?: Record<string, string>; sessionToken?: string }): string {
  const amzDate = o.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${o.region}/s3/aws4_request`;
  const q = new URLSearchParams(o.url.search);
  q.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  q.set("X-Amz-Credential", `${o.accessKeyId}/${scope}`);
  q.set("X-Amz-Date", amzDate);
  q.set("X-Amz-Expires", String(o.expires));
  if (o.sessionToken) q.set("X-Amz-Security-Token", o.sessionToken);
  const hs = Object.entries({ ...Object.fromEntries(Object.entries(o.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()])), host: o.url.host }).sort(([a], [b]) => (a < b ? -1 : 1));
  const signedHeaders = hs.map(([k]) => k).join(";");
  q.set("X-Amz-SignedHeaders", signedHeaders);
  const canonQuery = [...q.entries()].map(([k, v]): [string, string] => [enc(k), enc(v)]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
  const canon = [o.method, encPath(o.url.pathname), canonQuery, hs.map(([k, v]) => `${k}:${v}\n`).join(""), signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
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
    sessionToken: process.env.S3_SESSION_TOKEN || undefined,
  };
  const url = (key: string, query = "") => new URL(`${c.endpoint}/${c.bucket}/${key}${query}`);
  const signed = (method: string, u: URL, expires = 900) => presign({ method, url: u, accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken, region: c.region, expires, now: new Date() });
  const call = async (method: string, u: URL, body?: BodyInit, headers?: Record<string, string>) => {
    const res = await fetch(signed(method, u), { method, body, headers, duplex: body ? "half" : undefined } as RequestInit);
    if (!res.ok) throw new Error(`Storage ${method} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  const tag = (xml: string, t: string) => [...xml.matchAll(new RegExp(`<${t}>([^<]*)</${t}>`, "g"))].map((m) => m[1]!);
  return {
    kind: "s3",
    async abortUploadsUnder(prefix) {
      let n = 0;
      for (let keyMarker = "", idMarker = "", pages = 0; pages < 50; pages++) {
        const q = `?uploads=&prefix=${enc(prefix)}${keyMarker ? `&key-marker=${enc(keyMarker)}&upload-id-marker=${enc(idMarker)}` : ""}`;
        const xml = await (await call("GET", new URL(`${c.endpoint}/${c.bucket}${q}`))).text();
        for (const u of [...xml.matchAll(/<Upload>([\s\S]*?)<\/Upload>/g)].map((m) => m[1]!)) {
          await this.abortMultipart(tag(u, "Key")[0]!, tag(u, "UploadId")[0]!);
          n++;
        }
        if (tag(xml, "IsTruncated")[0] !== "true") break;
        keyMarker = tag(xml, "NextKeyMarker")[0] ?? "";
        idMarker = tag(xml, "NextUploadIdMarker")[0] ?? "";
      }
      return n;
    },
    async readUrl(key, seconds) {
      // Supabase's object signing: a token for this object only, valid for GET and HEAD with ranges.
      const base = process.env.SUPABASE_URL?.replace(/\/$/, "");
      const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!base || !service) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed to read stored files");
      const res = await fetch(`${base}/storage/v1/object/sign/${c.bucket}/${encPath(key).replace(/^\//, "")}`, {
        method: "POST",
        headers: { authorization: `Bearer ${service}`, apikey: service, "content-type": "application/json" },
        body: JSON.stringify({ expiresIn: Math.max(60, Math.round(seconds)) }),
      });
      if (!res.ok) throw new Error(`Storage sign failed (${res.status})`);
      const { signedURL } = (await res.json()) as { signedURL: string };
      return `${base}/storage/v1${signedURL}`;
    },
    async exists(key) {
      const res = await fetch(signed("HEAD", url(key)), { method: "HEAD" });
      if (res.status === 404) return false;
      if (!res.ok) throw new Error(`Storage HEAD failed (${res.status})`);
      return true;
    },
    async createMultipart(key) {
      const xml = await (await call("POST", url(key, "?uploads="))).text();
      const id = tag(xml, "UploadId")[0];
      if (!id) throw new Error("Storage did not return an upload id");
      return id;
    },
    async grantPart(key, mid, part, _origin, size) {
      // content-length is a signed header, so S3 refuses a part of any other length.
      return { url: presign({ method: "PUT", url: url(key, `?partNumber=${part}&uploadId=${enc(mid)}`), accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken, region: c.region, expires: 900, now: new Date(), headers: { "content-length": String(size) } }) };
    },
    async listParts(key, mid) {
      // S3 returns at most 1,000 parts a page: follow NextPartNumberMarker until the list ends.
      const out: { part: number; etag: string; size: number }[] = [];
      for (let marker = 0, pages = 0; pages < 20; pages++) {
        const xml = await (await call("GET", url(key, `?max-parts=1000&part-number-marker=${marker}&uploadId=${enc(mid)}`))).text();
        const parts = [...xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)].map((m) => m[1]!);
        for (const p of parts) out.push({ part: Number(tag(p, "PartNumber")[0]), etag: tag(p, "ETag")[0]!.replaceAll("&quot;", '"'), size: Number(tag(p, "Size")[0]) });
        if (tag(xml, "IsTruncated")[0] !== "true") break;
        marker = Number(tag(xml, "NextPartNumberMarker")[0]);
      }
      return out;
    },
    async completeMultipart(key, mid, parts) {
      const body = `<CompleteMultipartUpload>${[...parts].sort((a, b) => a.part - b.part).map((p) => `<Part><PartNumber>${p.part}</PartNumber><ETag>${p.etag.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
      await call("POST", url(key, `?uploadId=${enc(mid)}`), body, { "content-type": "application/xml" });
    },
    async abortMultipart(key, mid) {
      // Only "already gone" counts as done; any other failure is thrown so the purge retries.
      await call("DELETE", url(key, `?uploadId=${enc(mid)}`)).catch((e: Error) => {
        if (!/\((404)\)|NoSuchUpload/.test(e.message)) throw e;
      });
    },
    async grantDownload(key, _origin, fileName) {
      const u = url(key, `?response-content-disposition=${enc(`attachment; filename="${fileName.replace(/["\\]/g, "_")}"`)}`);
      return signed("GET", u, DOWNLOAD_TTL_MS / 1000);
    },
    async download(key, to, signal) {
      const res = await fetch(signed("GET", url(key)), { signal });
      if (!res.ok) throw new Error(`Storage GET failed (${res.status})`);
      await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(to), { signal });
    },
    async upload(key, from) {
      // Stream from disk: a derived database can be gigabytes, so it is never read into memory.
      // Up to 4 GiB goes in one PUT; larger files go as a multipart upload of 256 MiB parts.
      const size = statSync(from).size;
      const body = (start = 0, end = size - 1) => Readable.toWeb(createReadStream(from, { start, end })) as unknown as BodyInit;
      if (size <= 4 * 1024 ** 3) {
        await call("PUT", url(key), body(), { "content-length": String(size) });
        return;
      }
      const PART = 256 * 1024 * 1024;
      const mid = await this.createMultipart(key);
      try {
        const parts: { part: number; etag: string }[] = [];
        for (let n = 1, off = 0; off < size; n++, off += PART) {
          const end = Math.min(size, off + PART) - 1;
          const res = await call("PUT", url(key, `?partNumber=${n}&uploadId=${enc(mid)}`), body(off, end), { "content-length": String(end - off + 1) });
          parts.push({ part: n, etag: res.headers.get("etag") ?? "" });
        }
        await this.completeMultipart(key, mid, parts);
      } catch (e) {
        await this.abortMultipart(key, mid);
        throw e;
      }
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
