#!/usr/bin/env bash
# Build a release APK on this computer and install it on the phone connected by USB.
# No Expo account or cloud service is involved.
#
#   scripts/phone-release.sh                 # API = EXPO_PUBLIC_API_URL from mobile/.env
#   API_URL=https://... scripts/phone-release.sh
#   API_URL=local scripts/phone-release.sh   # backend on this laptop, through `adb reverse` (cable must stay in)
#
# Needs: Android SDK (ANDROID_HOME or ~/Android/Sdk), JDK 21, a phone with USB debugging on.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MOBILE="$ROOT/mobile"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}"
ADB="$(command -v adb || echo "$ANDROID_HOME/platform-tools/adb")"

# 1. Phone connected?
if ! "$ADB" get-state >/dev/null 2>&1; then
  echo "No phone found. Plug it in, turn on USB debugging and accept the prompt on the phone." >&2
  exit 1
fi
echo "Phone: $("$ADB" shell getprop ro.product.model | tr -d '\r')"

# 2. Which backend does this build talk to?
ENV_FILE="$MOBILE/.env"
BACKUP=""
if [ -n "${API_URL:-}" ]; then
  [ "$API_URL" = "local" ] && API_URL="http://localhost:4000"
  BACKUP="$(mktemp)"
  [ -f "$ENV_FILE" ] && cp "$ENV_FILE" "$BACKUP"
  # Keep every other line of .env (e.g. Supabase public values), replace only the API URL.
  { grep -v '^EXPO_PUBLIC_API_URL=' "$BACKUP" 2>/dev/null || true; echo "EXPO_PUBLIC_API_URL=$API_URL"; } > "$ENV_FILE"
fi
restore_env() { if [ -n "$BACKUP" ]; then cp "$BACKUP" "$ENV_FILE"; rm -f "$BACKUP"; fi; }
trap restore_env EXIT
echo "API: $(grep '^EXPO_PUBLIC_API_URL=' "$ENV_FILE" | cut -d= -f2-)"

# 3. Native project (generated from app.json; never edited by hand).
cd "$MOBILE"
if [ ! -d android ] || [ "${CLEAN:-0}" = "1" ]; then
  npx expo prebuild -p android --clean --no-install
fi

# 4. Build (arm64 only: every current Android phone; much faster).
rm -rf android/app/build/generated/assets/react/release android/app/build/outputs/apk/release
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
APK="$MOBILE/android/app/build/outputs/apk/release/app-release.apk"

# 5. Install and open.
"$ADB" install -r "$APK"
if grep -q '^EXPO_PUBLIC_API_URL=http://localhost' "$ENV_FILE"; then "$ADB" reverse tcp:4000 tcp:4000; fi
"$ADB" shell monkey -p com.mednexus.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
echo "Installed $(du -h "$APK" | cut -f1) APK and opened MedNexus."
