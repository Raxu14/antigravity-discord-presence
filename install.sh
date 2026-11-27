#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js 18+ is required: https://nodejs.org"; exit 1; }
printf "Paste your Discord Application ID (Enter to skip): "; read -r APPID
[ -n "$APPID" ] && node app/cli.js set-app-id "$APPID"
node app/cli.js install
node app/cli.js doctor
