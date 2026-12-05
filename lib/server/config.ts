// Server-mode limits (decision D6). Every value is overridable by environment so Nate can tune
// them once costs are known (PRD §14 Q3).
const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

const GB = 1024 ** 3;

export const limits = () => ({
  maxFileBytes: num("ARTHUR_MAX_FILE_BYTES", 2 * GB),
  quotaBytes: num("ARTHUR_QUOTA_BYTES", 5 * GB),
  queryMsPerDay: num("ARTHUR_QUERY_MS_PER_DAY", 60 * 60 * 1000),
  retentionDays: num("ARTHUR_RETENTION_DAYS", 90),
  /** S3 multipart minimum is 5 MiB; 16 MiB keeps a 2 GB file to 128 parts. */
  partSize: num("ARTHUR_PART_SIZE", 16 * 1024 * 1024),
});

/** Where the consent screen says data goes. Plain words, shown verbatim to the user. */
export const destinationLabel = () => process.env.ARTHUR_STORAGE_LABEL ?? (process.env.S3_ENDPOINT ? "Arthur's private storage (Supabase, United States)" : "This development server's disk");
