#!/usr/bin/env bash

# YAFRA Engineering Solutions Plc - YOS Production Linux/macOS Startup
set -e

echo "==============================================================================="
echo "               YAFRA ENGINEERING SOLUTIONS PLC - ADDIS ABABA"
echo "                 YAFRA OPERATING SYSTEM (YOS) - VERSION 1.0.0"
echo "==============================================================================="

command -v node >/dev/null 2>&1 || { echo "[ERROR] Node.js is required but not installed. Aborting." >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CORE_DIR="$SCRIPT_DIR/yos-core"
WEB_DIR="$SCRIPT_DIR/yos-web"

echo "[*] Launching YOS Backend on port 3001..."
cd "$CORE_DIR"
npm run build
node dist/src/server.js &
CORE_PID=$!

sleep 3

echo "[*] Launching YOS Web on port 3000..."
cd "$WEB_DIR"
npm run start &
WEB_PID=$!

echo "[OK] YOS successfully running!"
echo "     Web Portal: http://localhost:3000"
echo "     API Core:   http://localhost:3001/api"

trap "kill $CORE_PID $WEB_PID" EXIT
wait
