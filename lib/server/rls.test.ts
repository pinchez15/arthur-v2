// Cross-user isolation at the database layer (PRD §7.1, rubric blocking defect: one user's data reachable by another).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, closeDb } from "./db";

process.env.DATABASE_URL ??= "postgres://postgres@localhost:54329/arthur_test";
const A = "user_alice";
const B = "user_bob";

beforeAll(async () => {
  await asService((tx) => tx`DELETE FROM public.projects WHERE id LIKE 'rls_%'`);
  await asUser(A, (tx) => tx`INSERT INTO public.projects (id, name, manifest) VALUES ('rls_a', 'Alice project', '{}')`);
  await asUser(A, (tx) => tx`INSERT INTO public.sources (id, project_id, file_name, size, object_key) VALUES ('rls_src_a', 'rls_a', 'a.csv', 10, 'u/user_alice/rls_a/x')`);
});
afterAll(async () => {
  await asService((tx) => tx`DELETE FROM public.projects WHERE id LIKE 'rls_%'`);
  await closeDb();
});

describe("row-level security", () => {
  it("owner sees their own project and source", async () => {
    expect((await asUser(A, (tx) => tx`SELECT id FROM public.projects WHERE id = 'rls_a'`)).length).toBe(1);
    expect((await asUser(A, (tx) => tx`SELECT id FROM public.sources WHERE id = 'rls_src_a'`)).length).toBe(1);
  });

  it("another user sees nothing", async () => {
    expect((await asUser(B, (tx) => tx`SELECT id FROM public.projects`)).filter((r) => r.id === "rls_a").length).toBe(0);
    expect((await asUser(B, (tx) => tx`SELECT id FROM public.sources WHERE id = 'rls_src_a'`)).length).toBe(0);
  });

  it("another user cannot update or delete", async () => {
    const u = await asUser(B, (tx) => tx`UPDATE public.projects SET name = 'pwned' WHERE id = 'rls_a' RETURNING id`);
    expect(u.length).toBe(0);
    const d = await asUser(B, (tx) => tx`DELETE FROM public.projects WHERE id = 'rls_a' RETURNING id`);
    expect(d.length).toBe(0);
    expect((await asUser(A, (tx) => tx`SELECT name FROM public.projects WHERE id = 'rls_a'`))[0]!.name).toBe("Alice project");
  });

  it("cannot create rows owned by someone else", async () => {
    await expect(asUser(B, (tx) => tx`INSERT INTO public.projects (id, owner, name, manifest) VALUES ('rls_x', ${A}, 'x', '{}')`)).rejects.toThrow(/row-level security/);
  });

  it("cannot attach a source or queue a job on someone else's project", async () => {
    await expect(asUser(B, (tx) => tx`INSERT INTO public.sources (id, project_id, file_name, size, object_key) VALUES ('rls_src_b', 'rls_a', 'b.csv', 1, 'k')`)).rejects.toThrow(/row-level security/);
    await expect(asUser(B, (tx) => tx`INSERT INTO public.jobs (id, project_id, kind, payload) VALUES ('rls_job_b', 'rls_a', 'query', '{}')`)).rejects.toThrow(/row-level security/);
  });

  it("users can queue but not run or complete jobs", async () => {
    await asUser(A, (tx) => tx`INSERT INTO public.jobs (id, project_id, kind, payload) VALUES ('rls_job_a', 'rls_a', 'query', '{}')`);
    await expect(asUser(A, (tx) => tx`UPDATE public.jobs SET status = 'done', result = '{"forged":true}' WHERE id = 'rls_job_a'`)).rejects.toThrow(/row-level security/);
    await expect(asUser(A, (tx) => tx`INSERT INTO public.jobs (id, project_id, kind, payload, status) VALUES ('rls_job_c', 'rls_a', 'query', '{}', 'running')`)).rejects.toThrow(/row-level security/);
  });

  it("no claims means no rows", async () => {
    const rows = await asService(async (tx) => {
      await tx`SET LOCAL ROLE arthur_app`;
      return tx`SELECT id FROM public.projects`;
    });
    expect(rows.length).toBe(0);
  });

  it("the Data API role can't touch Truefield's tables, even with a valid user claim", async () => {
    for (const table of ["projects", "sources", "uploads", "jobs", "accounts", "purges"]) {
      await expect(
        asService(async (tx) => {
          await tx`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: A, role: "authenticated" })}, true)`;
          await tx`SET LOCAL ROLE authenticated`;
          return tx.unsafe(`SELECT 1 FROM public.${table} LIMIT 1`);
        }),
      ).rejects.toThrow(/permission denied/);
    }
  });
});
