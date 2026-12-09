#!/usr/bin/env bash
# Local Postgres for dev and tests (no Docker on the build machine, decision D7).
# Data lives in .data/pg; the server listens only on a unix socket + localhost:54329.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.data/pg"
PORT="${TRUEFIELD_PG_PORT:-54329}"
case "${1:-up}" in
  up)
    if [ ! -f "$DATA/PG_VERSION" ]; then
      mkdir -p "$DATA"
      initdb -D "$DATA" -U postgres --auth=trust -E UTF8 >/dev/null
      echo "listen_addresses = 'localhost'" >> "$DATA/postgresql.conf"
      echo "port = $PORT" >> "$DATA/postgresql.conf"
      echo "unix_socket_directories = '$DATA'" >> "$DATA/postgresql.conf"
    fi
    if ! pg_ctl -D "$DATA" status >/dev/null 2>&1; then
      pg_ctl -D "$DATA" -l "$DATA/server.log" -w start >/dev/null
    fi
    for db in arthur arthur_test; do
      psql -h localhost -p "$PORT" -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 || createdb -h localhost -p "$PORT" -U postgres "$db"
    done
    echo "postgres://postgres@localhost:$PORT/arthur"
    ;;
  down) pg_ctl -D "$DATA" -w stop >/dev/null && echo stopped ;;
  *) echo "usage: db.sh up|down"; exit 1 ;;
esac
