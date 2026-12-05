#!/bin/sh
# OS boundary for one sandboxed job (D11, D26). Set SANDBOX_WRAPPER="/srv/arthur/server/worker/sandbox-wrapper.sh".
# The launcher runs: sandbox-wrapper.sh <node> <args…> with cwd = the job directory and only the
# ARTHUR_SB_* limits in the environment. Every control applies to the whole process tree:
#   - systemd-run --scope: a transient cgroup with MemoryMax (no swap), TasksMax and CPUQuota;
#   - bwrap: no network or other namespaces; read-only mounts of exactly what the child needs
#     (the Node runtime, the app's server/ lib/ node_modules/ and package.json, system libraries);
#     the job directory is the only writable host path; /tmp is a size-capped private tmpfs;
#     the worker's cache, work and storage directories are never mounted; dies with its parent;
#   - prlimit: per-file size cap and CPU-seconds cap (the coordinator also caps total scratch);
#   - runs as the unprivileged "arthur-sandbox" user, never root.
# The worker refuses to start unless checkSandboxBoundary() proves network, memory, filesystem
# and cache are contained and a real query still runs (server/worker/run.ts).
set -eu
[ "$(uname -s)" = "Linux" ] || { echo "sandbox-wrapper.sh needs Linux" >&2; exit 126; }
MEM="${ARTHUR_SB_MEMORY_MB:?}"; PIDS="${ARTHUR_SB_PIDS:-64}"; SCRATCH="${ARTHUR_SB_SCRATCH_MB:-2048}"; CPU="${ARTHUR_SB_CPU_SECONDS:-120}"
APP="${ARTHUR_APP_DIR:-/srv/arthur}"
NODE_DIR="$(dirname "$(dirname "$(readlink -f "$1")")")"
JOB="$(pwd -P)"
exec systemd-run --quiet --scope --collect --uid=arthur-sandbox --gid=arthur-sandbox \
  -p MemoryMax="${MEM}M" -p MemorySwapMax=0 -p TasksMax="$PIDS" -p CPUQuota=100% \
  prlimit --fsize=$((SCRATCH * 1024 * 1024)) --cpu="$CPU" --core=0 -- \
  bwrap --unshare-all --die-with-parent --new-session --clearenv \
    --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind-try /lib64 /lib64 \
    --ro-bind "$NODE_DIR" "$NODE_DIR" \
    --ro-bind "$APP/server" "$APP/server" --ro-bind "$APP/lib" "$APP/lib" \
    --ro-bind "$APP/node_modules" "$APP/node_modules" --ro-bind "$APP/package.json" "$APP/package.json" \
    --bind "$JOB" "$JOB" --chdir "$JOB" \
    --size $((SCRATCH * 1024 * 1024)) --tmpfs /tmp --proc /proc --dev /dev \
    --setenv HOME "$JOB" \
    -- "$@"
