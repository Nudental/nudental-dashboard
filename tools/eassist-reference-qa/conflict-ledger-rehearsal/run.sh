#!/bin/sh
# Ephemeral, loopback-free PostgreSQL rehearsal of conflict-ledger.sql with synthetic rows.
# Usage: PGBIN=/usr/lib/postgresql/16/bin sh run.sh   (run as a non-root user)
set -eu
here=$(cd "$(dirname "$0")" && pwd); qa=$(dirname "$here"); work=$(mktemp -d)
"$PGBIN/initdb" -D "$work/data" -A trust -U pg >/dev/null
"$PGBIN/pg_ctl" -D "$work/data" -o "-k $work -c listen_addresses=" -l "$work/log" start >/dev/null
trap '"$PGBIN/pg_ctl" -D "$work/data" stop -m fast >/dev/null; rm -rf "$work"' EXIT
P="$PGBIN/psql -h $work -U pg -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "create database t"
$P -d t -f "$here/fixture.sql"
python3 -I -c "import re,sys;s=open(sys.argv[1]).read();print('\n'.join(re.findall(r'(CREATE OR REPLACE FUNCTION .*?AS \\\$\\\$.*?\\\$\\\$;)',s,re.S)))" "$qa/candidate.sql" > "$work/pr15.sql"
$P -d t -f "$work/pr15.sql"
out() { $P -d t -f "$here/check.sql" | tr '\n' ' '; echo; }
a=$(out); $P -d t -f "$qa/conflict-ledger.sql"; b=$(out)
c="insert into public.eassist_daily_reports_staging(report_date,office_canonical,email_message_id,staging_reason,validation_status)"
u="on conflict (office_canonical,report_date,email_message_id) where staging_reason='office_identity_conflict' do nothing"
$P -d t -c "$c values ('2181-03-01','Brick','m1','office_identity_conflict','pending') $u"
$P -d t -c "$c values ('2181-03-01','Brick','m1','office_identity_conflict','pending') $u"
$P -d t -c "$c values ('2181-03-02','Brick','m2','office_identity_conflict','rejected') $u"
rows=$($P -d t -tAc "select count(*) from public.eassist_daily_reports_staging"); d=$(out)
$P -d t -f "$qa/conflict-ledger-inverse.sql"; e=$(out)
test "$a" = "rcm:2181-03-01,2181-03-02 ref:2181-03-01,2181-03-02 md5:a97f08912019f001a1a6ba7e293fa58a,5eb7dccdec1b409b046118d8c0aa4369 idx:0 "
test "$b" = "rcm:2181-03-01,2181-03-02 ref:2181-03-01,2181-03-02 md5:c112f5072a585767b96ff91960bf36f4,19cfe4ce2808d8dbc14c67262b0e3602 idx:1 "
test "$rows" = 2
test "$d" = "rcm:2181-03-02 ref:2181-03-02 md5:c112f5072a585767b96ff91960bf36f4,19cfe4ce2808d8dbc14c67262b0e3602 idx:1 "
test "$e" = "$a"
echo "Passed: preimage guard, idempotent retry, pending conflict withheld on both RPCs, rejected conflict released, exact inverse."
