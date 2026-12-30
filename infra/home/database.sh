#!/bin/sh
set -eu
umask 077
case "$JARVIS_DATABASE" in jarvis_home|jarvis_home_restore_test) ;; *) exit 1;; esac
export PGDATA=/var/lib/postgresql/data/cluster
if [ ! -f "$PGDATA/home-ready" ]; then
  [ ! -e "$PGDATA" ] && [ "$1" = initialize ] || exit 1
  initdb --auth-local=peer --auth-host=reject --encoding=UTF8 >/dev/null
  echo 'local all all peer map=home' > "$PGDATA/pg_hba.conf"
  # Linux users inside the pinned postgres:17 Debian image. Client UIDs 1, 5 and 2.
  test "$(id -u daemon)" = 1 && test "$(id -u games)" = 5 && test "$(id -u bin)" = 2 || exit 1
  printf 'home postgres postgres\nhome postgres jarvis_migrator\nhome daemon jarvis_app\nhome games jarvis_sync\nhome bin jarvis_migrator\n' > "$PGDATA/pg_ident.conf"
  cat >> "$PGDATA/postgresql.conf" <<'EOF'
listen_addresses = ''
unix_socket_permissions = 0770
log_statement = 'none'
log_min_error_statement = 'panic'
log_parameter_max_length = 0
log_parameter_max_length_on_error = 0
EOF
  pg_ctl -o "-k /tmp" -w start >/dev/null
  export PGHOST=/tmp
  psql -X -v ON_ERROR_STOP=1 -c 'CREATE ROLE jarvis_app LOGIN' -c 'CREATE ROLE jarvis_migrator LOGIN SUPERUSER'
  createdb -O jarvis_migrator "$JARVIS_DATABASE"
  for f in /migrations/*/migration.sql; do
    psql -X -q -d "$JARVIS_DATABASE" -U jarvis_migrator -v ON_ERROR_STOP=1 -f "$f" >/dev/null
  done
  psql -X -v ON_ERROR_STOP=1 -c 'ALTER ROLE jarvis_sync LOGIN' -c 'ALTER ROLE jarvis_migrator NOSUPERUSER BYPASSRLS'
  pg_ctl -w stop >/dev/null
  echo "$JARVIS_DATABASE" > "$PGDATA/home-ready"
fi
test "$(cat "$PGDATA/home-ready")" = "$JARVIS_DATABASE"
exec postgres -k /var/run/postgresql
