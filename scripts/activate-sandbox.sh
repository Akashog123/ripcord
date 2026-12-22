#!/usr/bin/env bash
# Source this file: `source scripts/activate-sandbox.sh`
# Puts the hackathon CLIs (tirion, omega, sonar-scanner-npm) on PATH for this shell only.
# Nothing is written to your shell profile.

_nw_repo="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
if [[ -z "${NIGHTSHIFT_SANDBOX:-}" ]]; then
  if [[ -d "$_nw_repo/../.nightshift-tools" ]]; then
    NIGHTSHIFT_SANDBOX="$(cd "$_nw_repo/../.nightshift-tools" && pwd)"
  else
    NIGHTSHIFT_SANDBOX="$HOME/.nightshift-tools"
  fi
fi

# Native Windows programs need C:/style paths; cygpath only exists in Git Bash.
_nw_native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

export NIGHTSHIFT_SANDBOX
export TIRION_HOME="${TIRION_HOME:-$(_nw_native "$NIGHTSHIFT_SANDBOX/tirion-home")}"
export OMEGA_HOME="${OMEGA_HOME:-$(_nw_native "$NIGHTSHIFT_SANDBOX/omega-home")}"
export DO_NOT_TRACK=1
# NPM_CONFIG_PREFIX and NPM_CONFIG_CACHE are left alone on purpose. Pointing them outside the workspace
# makes Tirion ask for extra access, and an unattended run ends with permission_fail.
unset NPM_CONFIG_PREFIX NPM_CONFIG_CACHE
# npm puts global commands in <prefix>/bin on macOS and Linux, and in <prefix> on Windows.
export PATH="$NIGHTSHIFT_SANDBOX/bin:$NIGHTSHIFT_SANDBOX/npm-global/bin:$NIGHTSHIFT_SANDBOX/npm-global:$PATH"

# Keys live in the sandbox, outside the repository. Lines are read as data, never executed,
# and a value already set in the environment wins.
if [[ -f "$NIGHTSHIFT_SANDBOX/secrets.env" ]]; then
  while IFS='=' read -r _nw_name _nw_value || [[ -n "$_nw_name" ]]; do
    _nw_value="${_nw_value%$'\r'}"
    case "$_nw_name" in ''|\#*|*[!A-Z0-9_]*) continue ;; esac
    if [[ -n "$_nw_value" ]]; then
      if [[ -n "${ZSH_VERSION:-}" ]]; then _nw_current="${(P)_nw_name}"; else _nw_current="${!_nw_name:-}"; fi
      if [[ -z "$_nw_current" ]]; then export "$_nw_name=$_nw_value"; fi
    fi
  done < "$NIGHTSHIFT_SANDBOX/secrets.env"
  unset _nw_name _nw_value _nw_current
fi
unset -f _nw_native
unset _nw_repo
