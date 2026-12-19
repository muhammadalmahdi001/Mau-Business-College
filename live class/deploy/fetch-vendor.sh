#!/bin/sh
# Downloads third-party browser libraries that this image could not fetch while it was built. Run once on the server (needs internet access).
# Trust-on-first-use: the first run records each file's SHA-256 in deploy/vendor.lock; later runs refuse a file whose hash differs.
set -eu
cd "$(dirname "$0")/.."
LIVEKIT_CLIENT_VERSION="${LIVEKIT_CLIENT_VERSION:-2.9.0}"
mkdir -p frontend/vendor
fetch() { # name url
  out="frontend/vendor/$1"; curl -fsSL "$2" -o "$out.tmp"; sum=$(sha256sum "$out.tmp" | cut -d' ' -f1)
  if grep -q "^$1 " deploy/vendor.lock 2>/dev/null; then want=$(grep "^$1 " deploy/vendor.lock | cut -d' ' -f2); [ "$want" = "$sum" ] || { rm -f "$out.tmp"; echo "HASH MISMATCH for $1: expected $want got $sum" >&2; exit 1; }
  else echo "$1 $sum" >> deploy/vendor.lock; fi
  mv "$out.tmp" "$out"; echo "ok $1 $sum"
}
touch deploy/vendor.lock
fetch livekit-client.esm.mjs "https://cdn.jsdelivr.net/npm/livekit-client@${LIVEKIT_CLIENT_VERSION}/dist/livekit-client.esm.mjs"
echo "Done. Restart is not needed."
