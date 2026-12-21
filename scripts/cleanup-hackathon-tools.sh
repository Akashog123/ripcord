#!/usr/bin/env bash
# Removes every CLI, sign-in and cache this project put in its sandbox.
#
#   bash scripts/cleanup-hackathon-tools.sh                  show what goes, ask, then remove
#   bash scripts/cleanup-hackathon-tools.sh --yes            no question
#   bash scripts/cleanup-hackathon-tools.sh --logout-codex   also sign the Codex CLI out
#
# Codex is left alone by default: this project uses the Codex CLI that was already on the machine,
# so its sign-in is not ours to remove.
set -euo pipefail

assume_yes=false
logout_codex=false
for arg in "$@"; do
  case "$arg" in
    --yes) assume_yes=true ;;
    --logout-codex) logout_codex=true ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

# shellcheck source=scripts/activate-sandbox.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/activate-sandbox.sh"

# Only ever delete a folder with the sandbox's own name.
if [[ "$(basename "$NIGHTSHIFT_SANDBOX")" != ".nightshift-tools" ]]; then
  echo "Refusing to delete $NIGHTSHIFT_SANDBOX: its name is not .nightshift-tools" >&2
  exit 1
fi
if [[ ! -d "$NIGHTSHIFT_SANDBOX" ]]; then
  echo "Nothing to clean: $NIGHTSHIFT_SANDBOX does not exist."
  exit 0
fi

echo "This removes the Tirion, Omega and SonarScanner CLIs with their sign-ins and sessions:"
echo "  $NIGHTSHIFT_SANDBOX"
if [[ "$assume_yes" != true ]]; then
  read -r -p "Continue? [y/N] " answer
  [[ "$answer" == "y" || "$answer" == "Y" ]] || { echo "Nothing changed."; exit 0; }
fi

if command -v tirion >/dev/null 2>&1; then
  tirion auth logout || echo "Tirion had no subscription sign-in to remove."
  tirion service stop || echo "Tirion's background service was not running."
fi

if command -v cygpath >/dev/null 2>&1; then
  installer="$NIGHTSHIFT_SANDBOX/installer/install.ps1"
  if [[ -f "$installer" ]]; then
    powershell -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$installer")" \
      -Uninstall -RemoveUserData -NoEnvironmentUpdate \
      -InstallDir "$(cygpath -w "$NIGHTSHIFT_SANDBOX/bin")" || echo "Tirion's uninstaller reported a problem; removing its folder anyway."
  fi
else
  installer="$NIGHTSHIFT_SANDBOX/installer/install.sh"
  if [[ -f "$installer" ]]; then
    sh "$installer" --uninstall --remove-user-data --quit-app || echo "Tirion's uninstaller reported a problem; removing its folder anyway."
  fi
fi

if [[ "$logout_codex" == true ]] && command -v codex >/dev/null 2>&1; then
  codex logout
fi

rm -rf -- "$NIGHTSHIFT_SANDBOX"
echo "Removed $NIGHTSHIFT_SANDBOX"
