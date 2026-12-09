# Deploying Truefield

Truefield runs on the standard stack: Vercel (app and server compute), Supabase (Postgres and Storage) and Clerk (accounts). Local projects need none of it. Server projects need all three (D31).

## Current pilot

| Piece | Where |
|---|---|
| App | Vercel project `arthur` (team nate-cappaworkco's projects), region iad1, production at https://truefield.io (www redirects; the old https://arthur-blond-six.vercel.app still serves the same deployment) |
| Database | Supabase project `arthur` (`bghgpmnmazljytanaflc`), CappaWork org, us-east-1. App connects through the transaction pooler (port 6543) |
| Files | Supabase Storage, private bucket `arthur` |
| Accounts | Clerk keyless development instance. Claim it from the `claim_url` in `.clerk/.tmp/keyless.json` (local, gitignored) |
| Housekeeping | Vercel cron `/api/cron/sweep` every 5 minutes |
| Storage limits | Project file size limit 5 GiB (Storage settings; Supabase's 50 MB default also caps multipart uploads). Bucket `arthur` limit 2 GiB, matching `TRUEFIELD_MAX_FILE_BYTES` |

## Environment variables

`.env.example` lists every variable. Set them in Vercel for Production and Preview. Locally, put them in `.env.local` (or `.env.production.local` for `pnpm build && pnpm start`).

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Supabase transaction pooler URL (port 6543, `sslmode=require`) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk instance keys |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Used only on the server, to sign single-object read links for the engine |
| `S3_ENDPOINT` | `https://<ref>.storage.supabase.co/storage/v1/s3` |
| `S3_REGION`, `S3_BUCKET` | `us-east-1`, `arthur` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_SESSION_TOKEN` | Supabase S3 session-token mode: project ref, anon key, service-role key |
| `CRON_SECRET` | Vercel sends it to the cron route as a Bearer token |
| `TRUEFIELD_INGEST_DEADLINE_MS` | 720000, under the 800 s function limit |
| `TRUEFIELD_ENGINE_MEMORY_MB`, `TRUEFIELD_ENGINE_TEMP_MB` | Engine memory and scratch per job (2048, 400) |

Optional limits (D6): `TRUEFIELD_MAX_FILE_BYTES`, `TRUEFIELD_QUOTA_BYTES`, `TRUEFIELD_QUERY_MS_PER_DAY`, `TRUEFIELD_RETENTION_DAYS`.

## Database migrations

```bash
DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-2-us-east-1.pooler.supabase.com:5432/postgres?sslmode=require" \
  node --experimental-strip-types scripts/migrate.ts
```

Use the session pooler (5432) for migrations. The dev shim applies only to localhost.

## Deploy

```bash
vercel deploy --prod
```

The build runs `scripts/vendor-duckdb.mjs`. It vendors DuckDB-Wasm for the browser and installs the native `excel` and `httpfs` extensions for the build platform into `vendor/duckdb-ext`. `next.config.ts` ships those, and the Linux `libduckdb.so`, with the API functions.

Function memory is set to Performance in the project settings (`resourceConfig.functionDefaultMemoryType`).

## Checks

```bash
pnpm test                                   # unit and integration (local Postgres)
pnpm exec playwright test                   # e2e against http://localhost:3211
E2E_BASE=https://truefield.io pnpm exec playwright test
```

The server e2e tests sign in as a Clerk test user from `.env.e2e.local` (`E2E_CLERK_EMAIL`, `E2E_CLERK_PASSWORD`; `+clerk_test` addresses verify with code 424242). `e2e/server-large.spec.ts` also needs `E2E_LARGE_FILE`, a CSV over 1 GB.

## Known limits

- **Ingest scratch.** An import writes its Parquet copy to the function's `/tmp` before storing it, so the processed copy must fit there. CSVs compress several-fold, so this is rarely the binding limit below the 2 GB file cap. A file that doesn't fit fails with a clear message and nothing is kept.
- **Isolation.** It comes from the engine itself, not the OS (D31).

## Agent connector (MCP)

The MCP server is `app/mcp/route.ts` (D33); users add `https://truefield.io/mcp` in their AI app, as `/connect` explains. It needs these Clerk settings, on the dev instance now and again on the production instance:

1. **Configure → OAuth applications → Settings:** turn on **Dynamic client registration** (Claude, ChatGPT and Gemini register themselves) and the **aud claim**; set the default scopes to `profile email`.
2. Optionally add Google and Microsoft sign-in, so people can sign in with the account they already use.
3. If the URL ever changes, set `TRUEFIELD_MCP_URL` on Vercel: tokens are checked against it.

Check it: `/.well-known/oauth-protected-resource/mcp` names the Clerk issuer, and `/.well-known/oauth-authorization-server` shows a `registration_endpoint`. Then add the connector in Claude (Settings → Connectors → Add custom connector) and ask it to chart a CSV.

## Moving to production keys

1. Claim the Clerk instance, create a production instance on Truefield's domain, and replace the two Clerk keys.
2. Add the domain to the Vercel project.
3. Repeat the agent connector's Clerk settings on the production instance.
4. Redeploy.
