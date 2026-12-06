#!/usr/bin/env bash
set -euo pipefail

# Run from Terminal with: bash -c "$(curl -fsSL https://raw.githubusercontent.com/norman-AI-2025/SuaraTangan-ILMU/main/scripts/bootstrap-macos.sh)"
if [[ "$(uname -s)" != Darwin ]]; then
  echo 'This installer is for macOS only.' >&2
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  echo 'Installing Homebrew. macOS may request your password or Command Line Tools.'
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
fi
for brew_path in /opt/homebrew/bin /usr/local/bin; do
  if [[ -x "$brew_path/brew" ]]; then
    export PATH="$brew_path:$PATH"
    break
  fi
done
if ! command -v brew >/dev/null 2>&1; then
  echo 'Homebrew installation did not finish. Visit https://brew.sh/ and retry.' >&2
  exit 1
fi

packages=()
if ! command -v git >/dev/null 2>&1; then packages+=(git); fi
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then packages+=(node); fi
if ! command -v python3.12 >/dev/null 2>&1; then packages+=(python@3.12); fi
if ((${#packages[@]})); then brew install "${packages[@]}"; fi

if [[ ! -f scripts/setup-macos.sh ]]; then
  if [[ ! -d SuaraTangan-ILMU ]]; then
    git clone https://github.com/norman-AI-2025/SuaraTangan-ILMU.git
  fi
  if [[ ! -f SuaraTangan-ILMU/scripts/setup-macos.sh ]]; then
    echo 'SuaraTangan-ILMU exists but is not a complete clone. Open its folder and inspect it before retrying.' >&2
    exit 1
  fi
  cd SuaraTangan-ILMU
fi
if [[ ! -f ml/requirements-macos-intel.txt ]]; then
  git pull --ff-only
fi
bash scripts/setup-macos.sh
