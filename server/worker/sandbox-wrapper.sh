#!/bin/sh
# OS boundary for one sandboxed job (D11). Set SANDBOX_WRAPPER="/srv/arthur/server/worker/sandbox-wrapper.sh".
# The launcher runs: sandbox-wrapper.sh <node> <args…> with cwd = the job directory and only the
# ARTHUR_SB_* limits in the environment. Every control here applies to the whole process tree:
#   - systemd-run --scope: a transient cgroup with MemoryMax (no swap), TasksMax and CPUQuota;
#   - bwrap: no network, no other namespaces; the filesystem is read-only except the job
#     directory; /tmp is private and empty; the process dies with its parent;
#   - prlimit: file-size cap (scratch) and CPU-seconds cap as a second deadline;
#   - runs as the unprivileged "arthur-sandbox" user, never root.
# The worker refuses to start unless checkSandboxBoundary() proves network, memory and
# filesystem are contained (server/worker/run.ts).
set -eu
[ "$(uname -s)" = "Linux" ] || { echo "sandbox-wrapper.sh needs Linux" >&2; exit 126; }
MEM="${ARTHUR_SB_MEMORY_MB:?}"; PIDS="${ARTHUR_SB_PIDS:-64}"; SCRATCH="${ARTHUR_SB_SCRATCH_MB:-4096}"; CPU="${ARTHUR_SB_CPU_SECONDS:-120}"
JOB="$(pwd -P)"
exec systemd-run --quiet --scope --collect --uid=arthur-sandbox --gid=arthur-sandbox \
  -p MemoryMax="${MEM}M" -p MemorySwapMax=0 -p TasksMax="$PIDS" -p CPUQuota=100% \
  prlimit --fsize=$((SCRATCH * 1024 * 1024)) --cpu="$CPU" --core=0 -- \
  bwrap --unshare-all --die-with-parent --new-session \
    --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind-try /lib64 /lib64 --ro-bind-try /etc/ssl /etc/ssl \
    --ro-bind "$(dirname "$(dirname "$1")")" "$(dirname "$(dirname "$1")")" \
    --ro-bind-try /srv/arthur /srv/arthur \
    --bind "$JOB" "$JOB" --chdir "$JOB" \
    --tmpfs /tmp --proc /proc --dev /dev \
    --clearenv --setenv HOME "$JOB" \
    -- "$@"
