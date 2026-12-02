#!/usr/bin/env bash
# Render build step (see render.yaml).
# Builds the API, creates and seeds the SQLite database when it is missing, then
# exports the portal so yos-core can serve it from the same origin.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Building YOS Core API"
cd "$ROOT/yos-core"
npm install --include=dev --no-audit --no-fund
npx prisma generate
npm run build

if [ ! -f prisma/yos_dev.db ]; then
  echo "==> Creating and seeding the database"
  npx prisma db push --skip-generate
  npx ts-node prisma/seed.ts
  npx ts-node prisma/seed_permissions.ts
else
  echo "==> Database already present, skipping seed"
fi

echo "==> Exporting the portal"
cd "$ROOT/yos-web"
npm install --include=dev --no-audit --no-fund
YOS_MOBILE=1 npx next build

echo "==> Build complete"
