// Development storage endpoint (decision D7): receives upload parts at server-issued, HMAC-signed,
// expiring URLs, the same shape as presigned S3 part URLs in production. Disabled when S3 is configured.
import { NextResponse } from "next/server";
import path from "node:path";
import { fsStorage, PartSizeError, verifyPartToken } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

export async function PUT(req: Request) {
  if (process.env.S3_ENDPOINT) return NextResponse.json({ error: "Not available" }, { status: 404 });
  const grant = verifyPartToken(new URL(req.url).searchParams.get("t") ?? "");
  if (!grant) return NextResponse.json({ error: "This upload link expired. Resume the upload." }, { status: 403 });
  if (!req.body) return NextResponse.json({ error: "Empty part" }, { status: 400 });
  try {
    await fsStorage(path.resolve(/*turbopackIgnore: true*/ process.env.ARTHUR_FS_STORAGE ?? ".data/storage")).writePart(grant.multipartId, grant.part, req.body, grant.size);
  } catch (e) {
    if (e instanceof PartSizeError) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: "This upload is no longer open." }, { status: 410 });
  }
  return new NextResponse(null, { status: 200, headers: { etag: `"${grant.part}"` } });
}
