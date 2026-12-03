#!/usr/bin/env bash
# Phase 4 Physical Android Device Validation & Performance Telemetry Script
# Usage: ./validate_android_device.sh [optional_path_to_VanguardUE5.apk]
set -euo pipefail

PKG="com.vanguard.tacticalfps"
APK_PATH="${1:-}"

if ! command -v adb >/dev/null 2>&1; then
  echo "ERROR: adb not found in PATH. Install Android SDK platform-tools." >&2
  exit 1
fi

echo "=== 1. Checking Connected Physical Android Devices ==="
DEVICES=$(adb devices | awk 'NR>1 && $2=="device" {print $1}')
if [ -z "$DEVICES" ]; then
  echo "No authorized physical Android device connected via USB/ADB."
  echo "Connect an arm64-v8a Android 9+ (API 28+) device with USB Debugging enabled and re-run."
  exit 0
fi

DEV=$(echo "$DEVICES" | head -n 1)
echo "Selected Device: $DEV"

echo "=== 2. Device Hardware & Graphics Capability Audit ==="
ABI=$(adb -s "$DEV" shell getprop ro.product.cpu.abi | tr -d '\r')
SDK=$(adb -s "$DEV" shell getprop ro.build.version.sdk | tr -d '\r')
MODEL=$(adb -s "$DEV" shell getprop ro.product.model | tr -d '\r')
MEM_KB=$(adb -s "$DEV" shell grep MemTotal /proc/meminfo | awk '{print $2}')
GPU_INFO=$(adb -s "$DEV" shell dumpsys SurfaceFlinger | grep -m 1 "GLES:" || true)

echo "Model:   $MODEL"
echo "ABI:     $ABI (Required: arm64-v8a)"
echo "Android: API $SDK (Required: >= 28)"
echo "RAM:     $((MEM_KB / 1024)) MB"
echo "GPU:     $GPU_INFO"

if [ "$ABI" != "arm64-v8a" ]; then
  echo "WARNING: Non-arm64 ABI detected ($ABI). VANGUARD UE5 targets arm64-v8a." >&2
fi

if [ -n "$APK_PATH" ] && [ -f "$APK_PATH" ]; then
  echo "=== 3. Installing & Launching APK ($APK_PATH) ==="
  adb -s "$DEV" install -r "$APK_PATH"
  adb -s "$DEV" shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1
  sleep 8
  echo "=== 4. Live Memory & Frame-Time Telemetry ==="
  adb -s "$DEV" shell dumpsys meminfo "$PKG" | head -n 25
  adb -s "$DEV" shell dumpsys gfxinfo "$PKG" framestats | head -n 30 || true
  echo "=== 5. Thermal Status ==="
  adb -s "$DEV" shell dumpsys thermalservice | head -n 20 || true
fi
