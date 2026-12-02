#!/bin/bash
# Builds the bundled YOS Android APK using the installed Android SDK build-tools
# (no Gradle required): aapt2 -> javac -> d8 -> zipalign -> apksigner.
set -euo pipefail

cd "$(dirname "$0")/.."   # yos-web/
SDK="${ANDROID_SDK_ROOT:-/c/Users/marko/toolchains/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM_JAR="$SDK/platforms/android-34/android.jar"
SHELL_DIR="android-shell"
KEYSTORE="$HOME/.android/debug.keystore"
OUTPUT="yos-1.0-debug.apk"

if [ ! -d out ]; then
  echo "out/ is missing. Run: npm run build:mobile"
  exit 1
fi
if [ ! -f "$PLATFORM_JAR" ]; then
  echo "android.jar not found at $PLATFORM_JAR"
  exit 1
fi

# Launcher icons are generated from the YAFRA logo on every build so they can
# never drift from public/yafra-logo.jpg.
java scripts/GenerateLauncherIcon.java public/yafra-logo.jpg "$SHELL_DIR/res"

rm -rf "$SHELL_DIR/build" "$SHELL_DIR/assets"
mkdir -p "$SHELL_DIR/build/gen" "$SHELL_DIR/build/classes" "$SHELL_DIR/build/dex" "$SHELL_DIR/assets"
cp -r out "$SHELL_DIR/assets/www"
# The walkthrough videos are not part of the phone app; keep the bundle small.
rm -rf "$SHELL_DIR/assets/www/guide"

cd "$SHELL_DIR"

echo "[1/6] aapt2 compile"
"$BT/aapt2.exe" compile --dir res -o build/res.zip

echo "[2/6] aapt2 link"
"$BT/aapt2.exe" link \
  -o build/base.apk \
  -I "$PLATFORM_JAR" \
  --manifest AndroidManifest.xml \
  --java build/gen \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  build/res.zip

echo "[3/6] javac"
javac -nowarn -source 8 -target 8 -bootclasspath "$PLATFORM_JAR" \
  -d build/classes \
  $(find src build/gen -name '*.java')

echo "[4/6] d8"
# build-tools 34's d8 crashes on JDK 21; the cmdline-tools copy is newer.
R8_JAR="$SDK/cmdline-tools/latest/lib/r8.jar"
if [ -f "$R8_JAR" ]; then
  java -cp "$R8_JAR" com.android.tools.r8.D8 --lib "$PLATFORM_JAR" --min-api 24 \
    --output build/dex $(find build/classes -name '*.class')
else
  "$BT/d8.bat" --lib "$PLATFORM_JAR" --min-api 24 --output build/dex \
    $(find build/classes -name '*.class')
fi
# aapt2 on Windows stores asset names with backslashes, which the runtime cannot
# open, so the web bundle is added with jar (forward-slash entries).
jar -ufM build/base.apk -C build/dex classes.dex
jar -ufM build/base.apk -C . assets

echo "[5/6] zipalign"
"$BT/zipalign.exe" -f -p 4 build/base.apk build/aligned.apk

echo "[6/6] apksigner"
"$BT/apksigner.bat" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias androiddebugkey \
  --out "../$OUTPUT" \
  build/aligned.apk

echo "Built: $(cd .. && pwd)/$OUTPUT"
