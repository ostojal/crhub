#!/bin/bash
# Privremena baza: shema iz db/ + izmišljeni podaci, i PostgREST na 54321
set -e
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$1; PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}; POSTGREST=${POSTGREST:-$HERE/bin/postgrest}; D=${PGWORK:-/tmp/crhub-pg}
RUN=""; [ "$(id -u)" = 0 ] && RUN="runuser -u postgres --"
if [ -f "$D/data/postmaster.pid" ]; then $RUN $PGBIN/pg_ctl -D "$D/data" -m immediate stop >/dev/null || true; fi
[ -f "$D/pids" ] && kill $(cat "$D/pids") 2>/dev/null || true
rm -rf "$D"; mkdir -p "$D"; [ -n "$RUN" ] && chown postgres "$D"
$RUN $PGBIN/initdb -D "$D/data" -U postgres -A trust --locale=C -E UTF8 >/dev/null
$RUN $PGBIN/pg_ctl -D "$D/data" -o "-p 55432 -k /tmp" -l "$D/pg.log" -w start >/dev/null
P="$PGBIN/psql -h localhost -p 55432 -U postgres -v ON_ERROR_STOP=1 -q"
$P -f "$HERE/base.sql"
for f in rbac emails emails-v2 email-threads email-images projects follow-up campaigns contacts-categories 2026-12-1-status 2026-12-2-unapredjenja 2026-12-3-push 2027-01-1-oznake-i-termini 2027-01-2-iphone; do
  $P -f "$REPO/db/$f.sql" >/dev/null 2>"$D/err" || { echo "== $f"; grep -v NOTICE "$D/err"; exit 1; }
done
$P -c "grant usage on schema public to service_role; grant all on all tables in schema public to service_role; grant all on all sequences in schema public to service_role; grant execute on all functions in schema public to service_role;"
$P -f "$HERE/seed.sql"
cat > "$D/rest.conf" <<C
db-uri = "postgres://postgres@localhost:55432/postgres"
db-schemas = "public"
db-anon-role = "service_role"
server-port = 54322
db-max-rows = 1000
C
nohup "$POSTGREST" "$D/rest.conf" > "$D/rest.log" 2>&1 & echo $! >> "$D/pids"
# supabase-js zove /rest/v1/…
nohup node -e '
const http=require("http");http.createServer((q,s)=>{delete q.headers.authorization;const p=http.request({host:"127.0.0.1",port:54322,path:q.url.replace("/rest/v1",""),method:q.method,headers:q.headers},r=>{s.writeHead(r.statusCode,r.headers);r.pipe(s)});p.on("error",e=>{s.statusCode=502;s.end(String(e))});q.pipe(p)}).listen(54321)' > "$D/proxy.log" 2>&1 & echo $! >> "$D/pids"
for i in $(seq 20); do curl -sf "localhost:54321/rest/v1/users?select=id&limit=1" >/dev/null && echo "baza radi" && exit 0; sleep 0.5; done; cat "$D/rest.log"; exit 1
