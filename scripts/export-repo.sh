#!/usr/bin/env bash
# Create a clean source archive from the current working tree.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/winnet-tunnel.tar.gz}"

tar -C "$ROOT" \
  --exclude='./node_modules' \
  --exclude='./.next' \
  --exclude='./.git' \
  --exclude='./.env' \
  --exclude='./.env.local' \
  --exclude='./.env.production' \
  --exclude='./.env.development' \
  --exclude='./downloads' \
  --exclude='./coverage' \
  --exclude='./winnet-tunnel.tar.gz' \
  --exclude='./winnet-tunnel.zip' \
  -czf "$OUT" .

echo "Created: $OUT"
