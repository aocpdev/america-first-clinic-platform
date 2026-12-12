#!/usr/bin/env bash
# Never attach to an existing database. Run from a clean release checkout.
set -euo pipefail
cd "$(dirname "$0")/../.."
for file in .env .env.local .env.test .env.test.local prisma/.env; do
  if [[ -e "$file" ]]; then echo "Use a clean checkout without $file" >&2; exit 1; fi
done
exec env -i PATH="$PATH" LANG=C LC_ALL=C bash -seu -o pipefail <<'ISOLATED_RUN'
umask 077
base=$(mktemp -d /tmp/gvh-portal.XXXXXXXX)
cleanup() {
  if [[ -e "$base/db/postmaster.pid" ]]; then
    pg_ctl -D "$base/db" -m fast -w stop || return 1
  fi
  rm -rf -- "$base"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
port=55439
password=$(openssl rand -hex 24)
printf '%s\n' "$password" > "$base/password"
initdb -U portal_fixture --no-locale -E UTF8 -D "$base/db" --auth-local=trust --auth-host=scram-sha-256 --pwfile="$base/password" > /dev/null
pg_ctl -D "$base/db" -l "$base/postgres.log" -o "-k $base -h 127.0.0.1 -p $port" -w start
createdb -U portal_fixture -h "$base" -p "$port" gvh_affiliate_test
psql -X -q -U portal_fixture -h "$base" -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -c 'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;'
export DATABASE_URL="postgresql://portal_fixture:$password@127.0.0.1:$port/gvh_affiliate_test"
export DIRECT_URL="$DATABASE_URL" RX_TEST_DATABASE_URL="$DATABASE_URL" AFFILIATE_TEST_DATABASE_URL="$DATABASE_URL"
export NEXT_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
# Historical migration replay is a separate release check. Only bootstrap this fresh cluster.
# Apply the exact additive migration to a fresh pre-catalog schema.
sed -e '/^  storeConsultation StoreConsultation?/d' -e '/^  catalogSettings PartnerSettings?/d' -e '/^  partnerProducts PartnerProduct/d' -e '/^  partnerTerms PartnerOrderTerms?/d' -e '/^\/\/ No row is the legacy portal/,$d' prisma/schema.prisma > "$base/schema.prisma"
node_modules/.bin/prisma db push --schema "$base/schema.prisma" --skip-generate
psql -X -q -U portal_fixture -h "$base" -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -f prisma/migrations/20261212121000_partner_catalog/migration.sql
psql -X -q -U portal_fixture -h "$base" -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -f prisma/migrations/20261212161000_portal_store_links/migration.sql
psql -X -q -U portal_fixture -h "$base" -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -f prisma/migrations/20261212165408_portal_store_consultations/migration.sql
psql -X -q -U portal_fixture -h "$base" -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -f prisma/migrations/20261212171051_portal_store_branding/migration.sql
PGPASSWORD="$password" psql -X -q -U portal_fixture -h 127.0.0.1 -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -f scripts/tests/rx-settlement-local.sql
psql -X -q -U portal_fixture -h "$base" -p "$port" -d gvh_affiliate_test -v ON_ERROR_STOP=1 -f scripts/tests/rx-acquisition-prototype.sql
export NODE_OPTIONS="--require=./scripts/tests/portal-offline.cjs"
node --import tsx scripts/tests/affiliate-ui-fixture.ts
# The customer isolation suite also needs an unrelated buyer with an order.
result=0
node --import tsx scripts/tests/portal-observations.ts || result=1
node --import tsx scripts/tests/portal-pricing.ts || result=1
node --import tsx --test --test-concurrency=1 lib/*/*.test.ts || result=1
exit "$result"
ISOLATED_RUN
