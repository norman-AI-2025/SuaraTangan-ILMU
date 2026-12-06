#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then echo 'Install Node.js 20+ from https://nodejs.org/' >&2; exit 1; fi
node -e 'if (+process.versions.node.split(".")[0] < 20) process.exit(1)' || { echo 'Node.js 20+ is required.' >&2; exit 1; }
if ! command -v python3.12 >/dev/null 2>&1; then echo 'Install Python 3.12 from https://www.python.org/downloads/' >&2; exit 1; fi
if [ ! -x ml/.venv/bin/python ]; then python3.12 -m venv ml/.venv; fi
ml/.venv/bin/python -m pip install -r ml/requirements.txt
npm ci
echo 'When ready, open http://127.0.0.1:5173/frontend-design-ILMU/'
exec npm run dev
