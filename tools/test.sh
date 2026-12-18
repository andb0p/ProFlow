#!/bin/sh
# Runs every ProFlow check. Needs Python 3 and Node with Playwright (npm i -g playwright; npx playwright install chromium).
set -e
cd "$(dirname "$0")/.."
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
python3 tools/check_prompt.py
python3 tools/build_single.py --check
node tools/tests/render.js
node tools/tests/fuzz.js 500
node tools/tests/page.js
node tools/tests/single.js
echo "Every check passed."
