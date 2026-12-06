#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then echo 'Install Node.js 20+ from https://nodejs.org/' >&2; exit 1; fi
node -e 'if (+process.versions.node.split(".")[0] < 20) process.exit(1)' || { echo 'Node.js 20+ is required.' >&2; exit 1; }
if ! command -v python3.12 >/dev/null 2>&1; then echo 'Install Python 3.12 from https://www.python.org/downloads/' >&2; exit 1; fi
venv=ml/.venv
requirements=ml/requirements.txt
pip_options=()
if [[ "$(uname -m)" == x86_64 ]]; then
  if [[ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" == 1 ]]; then
    echo 'This Terminal is running under Rosetta. Reopen Terminal without Rosetta and retry.' >&2
    exit 1
  fi
  if [[ "$(sw_vers -productVersion | cut -d. -f1)" -lt 13 ]]; then
    echo 'Intel Mac setup requires macOS 13 or newer.' >&2
    exit 1
  fi
  venv=ml/.venv-intel
  requirements=ml/requirements-macos-intel.txt
  pip_options+=(--only-binary=:all:)
fi
if [ ! -x "$venv/bin/python" ]; then python3.12 -m venv "$venv"; fi
"$venv/bin/python" -m pip install ${pip_options[@]+"${pip_options[@]}"} -r "$requirements"
export BIM_PYTHON="${BIM_PYTHON:-$PWD/$venv/bin/python}"
npm ci
echo 'Starting the app; your browser will open when the local server is ready.'
(
  for attempt in {1..120}; do
    if curl --silent --fail --max-time 2 http://127.0.0.1:5173/frontend-design-ILMU/ >/dev/null; then
      open http://127.0.0.1:5173/frontend-design-ILMU/
      exit 0
    fi
    sleep 1
  done
) &
exec npm run dev
