#!/usr/bin/env bash
set -euo pipefail

# Run from Terminal using the command on the setup page.
if [[ "$(uname -s)" != Darwin ]]; then
  echo 'This installer is for macOS only.' >&2
  exit 1
fi

if [[ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" == 1 ]]; then
  echo 'This Terminal is running under Rosetta. Reopen Terminal without Rosetta and retry.' >&2
  exit 1
fi
if ! command -v brew >/dev/null 2>&1 && [[ ! -x /opt/homebrew/bin/brew && ! -x /usr/local/bin/brew ]]; then
  echo 'Installing Homebrew. macOS may request your password or Command Line Tools.'
  brew_installer="$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  /bin/bash -c "$brew_installer"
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
if ! git --version >/dev/null 2>&1; then packages+=(git); fi
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then packages+=(node); fi
if ! command -v python3.12 >/dev/null 2>&1; then packages+=(python@3.12); fi
if ((${#packages[@]})); then brew install "${packages[@]}"; fi

if [[ ! -f scripts/setup-macos.sh ]]; then
  repo=~/SuaraTangan-ILMU
  if [[ ! -e "$repo" ]]; then
    git clone https://github.com/norman-AI-2025/SuaraTangan-ILMU.git "$repo"
  elif [[ ! -f "$repo/scripts/setup-macos.sh" ]]; then
    echo 'SuaraTangan-ILMU exists but is not a complete clone. Open its folder and inspect it before retrying.' >&2
    exit 1
  else
    git -C "$repo" pull --ff-only
  fi
  cd "$repo"
fi
bash scripts/setup-macos.sh
