#!/usr/bin/env bash
set -euo pipefail

# VANGUARD UE5 — Phase 9 Linux (Client + Dedicated Server) & Android (APK + AAB) Release Builder
# Usage:
#   UE_ROOT=/opt/UnrealEngine/5.4 ./Tools/build_release_linux_android.sh --target all --config shipping
#   ./Tools/build_release_linux_android.sh --target all --config all --dry-run

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
UPROJECT="${PROJECT_DIR}/VanguardUE5.uproject"
DIST_DIR="${PROJECT_DIR}/Dist"
UE_ROOT="${UE_ROOT:-/opt/UnrealEngine/UE_5.4}"

TARGET="all"        # linux | linux-server | android | all
CONFIG="all"        # development | shipping | all
DRY_RUN=0
VERSION_TAG="${VERSION_TAG:-0.9.0}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --config) CONFIG="$2"; shift 2 ;;
    --ue-root) UE_ROOT="$2"; shift 2 ;;
    --version) VERSION_TAG="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help)
      echo "Usage: $0 [--target linux|linux-server|android|all] [--config development|shipping|all] [--ue-root PATH] [--version TAG] [--dry-run]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

RUN_UAT="${UE_ROOT}/Engine/Build/BatchFiles/RunUAT.sh"

run_cmd() {
  echo "[CMD] $*"
  if [[ "${DRY_RUN}" -eq 0 ]]; then
    "$@"
  fi
}

preflight_check() {
  echo "==> Preflight validation for ${UPROJECT}"
  [[ -f "${UPROJECT}" ]] || { echo "ERROR: Missing ${UPROJECT}" >&2; exit 1; }
  [[ -f "${PROJECT_DIR}/Content/Data/DT_VanguardWeapons.json" ]] || { echo "ERROR: Missing synced weapon table (run Tools/sync_shared_data_to_ue5.mjs)" >&2; exit 1; }
  [[ -f "${PROJECT_DIR}/ImportStaging/EasternBago/BagoEast_UE5_Manifest.json" ]] || { echo "ERROR: Missing Eastern Bago GIS export (run tools/gis/export_unreal_bago.py)" >&2; exit 1; }
  if [[ "${DRY_RUN}" -eq 0 && ! -x "${RUN_UAT}" ]]; then
    echo "ERROR: RunUAT.sh not found at ${RUN_UAT}. Set UE_ROOT to your UE 5.4+ installation or pass --dry-run." >&2
    exit 1
  fi
  mkdir -p "${DIST_DIR}"
}

build_linux_client() {
  local cfg="$1"
  local cfg_ue="Development"
  [[ "${cfg}" == "shipping" ]] && cfg_ue="Shipping"
  local out_dir="${DIST_DIR}/LinuxClient_${cfg_ue}"
  echo "==> Building Linux Client (${cfg_ue})"
  run_cmd "${RUN_UAT}" BuildCookRun \
    -project="${UPROJECT}" \
    -noP4 -platform=Linux -clientconfig="${cfg_ue}" \
    -cook -allmaps -build -stage -pak -archive \
    -archivedirectory="${out_dir}" \
    -utf8output

  if [[ "${cfg}" == "shipping" ]]; then
    local archive="${DIST_DIR}/VANGUARD-UE5-${VERSION_TAG}-Linux-x64.tar.gz"
    echo "==> Packaging Linux Shipping distribution archive: ${archive}"
    run_cmd tar -czf "${archive}" -C "${out_dir}" .
    run_cmd sha256sum "${archive}"
  fi
}

build_linux_server() {
  local cfg="$1"
  local cfg_ue="Development"
  [[ "${cfg}" == "shipping" ]] && cfg_ue="Shipping"
  local out_dir="${DIST_DIR}/LinuxDedicatedServer_${cfg_ue}"
  echo "==> Building Linux Dedicated Server (${cfg_ue})"
  run_cmd "${RUN_UAT}" BuildCookRun \
    -project="${UPROJECT}" \
    -noP4 -platform=Linux -server -noclient -serverconfig="${cfg_ue}" \
    -cook -allmaps -build -stage -pak -archive \
    -archivedirectory="${out_dir}" \
    -utf8output

  if [[ "${cfg}" == "shipping" ]]; then
    local archive="${DIST_DIR}/VANGUARD-UE5-Server-${VERSION_TAG}-Linux-x64.tar.gz"
    echo "==> Packaging Linux Dedicated Server archive: ${archive}"
    run_cmd tar -czf "${archive}" -C "${out_dir}" .
    run_cmd sha256sum "${archive}"
  fi
}

build_android() {
  local cfg="$1"
  local cfg_ue="Development"
  local extra_flags=()
  if [[ "${cfg}" == "shipping" ]]; then
    cfg_ue="Shipping"
    # Produce both Shipping APK and Play-ready Android App Bundle (AAB)
    extra_flags+=(-distribution -AndroidPackageAAB)
  fi
  local out_dir="${DIST_DIR}/Android_${cfg_ue}"
  echo "==> Building Android ASTC (${cfg_ue})"
  run_cmd "${RUN_UAT}" BuildCookRun \
    -project="${UPROJECT}" \
    -noP4 -platform=Android -cookflavor=ASTC -clientconfig="${cfg_ue}" \
    -cook -allmaps -build -stage -pak -package -archive \
    -archivedirectory="${out_dir}" \
    "${extra_flags[@]}" \
    -utf8output
}

preflight_check

CONFIGS=()
case "${CONFIG}" in
  development) CONFIGS=("development") ;;
  shipping) CONFIGS=("shipping") ;;
  all) CONFIGS=("development" "shipping") ;;
  *) echo "Invalid --config: ${CONFIG}" >&2; exit 2 ;;
esac

for cfg in "${CONFIGS[@]}"; do
  case "${TARGET}" in
    linux) build_linux_client "${cfg}" ;;
    linux-server) build_linux_server "${cfg}" ;;
    android) build_android "${cfg}" ;;
    all)
      build_linux_client "${cfg}"
      build_linux_server "${cfg}"
      build_android "${cfg}"
      ;;
    *) echo "Invalid --target: ${TARGET}" >&2; exit 2 ;;
  esac
done

echo "==> Build pipeline complete (DRY_RUN=${DRY_RUN}, TARGET=${TARGET}, CONFIG=${CONFIG})"
