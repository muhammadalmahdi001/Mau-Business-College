#!/bin/sh
# Writes /platform/mau-config.js (the gateway builds the same file per request): where "Back to MAU portal" points.
set -eu
u="${MAU_PORTAL_URL:-/}"
case "$u" in https://*|http://*|/*) ;; *) u="/" ;; esac
u=$(printf '%s' "$u" | tr -d '"\\<> \t\r\n')
printf 'window.MAU_PORTAL_URL="%s";\n' "$u" > /usr/share/nginx/html/platform/mau-config.js
