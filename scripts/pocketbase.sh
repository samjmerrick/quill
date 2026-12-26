#!/usr/bin/env bash
# Prints the path of the PocketBase Quill is made for, downloading and checking it the first time.
#   PB_BIN=<path> uses that one instead
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${PB_BIN:-}" ]; then echo "$PB_BIN"; else node session/pocketbase.mjs "$PWD/node_modules/.cache/pocketbase"; fi
