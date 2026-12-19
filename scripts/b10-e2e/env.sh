# Source me: SLOT=<n> source scripts/b10-e2e/env.sh   (one slot = own repo copy, own DB, own ports)
export SLOT=${SLOT:-0}
export ROOT=${ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}
export DBNAME=mau$SLOT API_PORT=$((4100+SLOT)) WEB_PORT=$((5200+SLOT))
export DATABASE_URL=postgresql://postgres@localhost:5439/$DBNAME PRISMA_PG_ADAPTER=1 JWT_SECRET=testsecret-testsecret-testsecret-1234
export B10_WEB=http://127.0.0.1:$WEB_PORT B10_ROOT=$ROOT
