#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
src="$root/shared/contracts.ts"
for dest in "$root/mobile/src/contracts.ts" "$root/supabase/functions/_shared/contracts.ts"; do
  mkdir -p "$(dirname "$dest")"
  { echo "// Generated from shared/contracts.ts. Do not edit."; cat "$src"; } > "$dest"
done
echo "contracts synced"
