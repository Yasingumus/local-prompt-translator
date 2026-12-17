#!/bin/sh
# Double-click on macOS, or run "sh start.command" on macOS and Linux.
cd "$(dirname "$0")" || exit 1
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js was not found. Install it from https://nodejs.org and try again."
  exit 1
fi
exec node server.js --open
