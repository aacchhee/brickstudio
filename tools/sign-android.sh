#!/usr/bin/env bash
# Keep signing material out of Gradle, the source tree and the output directory.
set -euo pipefail
umask 077
sdk="$ANDROID_HOME/build-tools/35.0.0"
unsigned=(android/build/outputs/apk/release/*-unsigned.apk)
test "${#unsigned[@]}" = 1
"$sdk/zipalign" -c 4 "${unsigned[0]}"
if [[ $1 == test ]]; then
    target="$RUNNER_TEMP/test-release.apk"
    file="$HOME/.android/debug.keystore"
    alias=androiddebugkey
    export ANDROID_KEYSTORE_PASSWORD=android
elif [[ $1 == release ]]; then
    : "${ANDROID_KEYSTORE_BASE64:?Configure ANDROID_KEYSTORE_BASE64 before releasing}"
    : "${ANDROID_KEYSTORE_PASSWORD:?Configure ANDROID_KEYSTORE_PASSWORD before releasing}"
    file=$(mktemp "$RUNNER_TEMP/keystore.XXXXXX")
    trap 'rm -f "$file"' EXIT
    printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$file"
    unset ANDROID_KEYSTORE_BASE64
    alias=brickstudio
    target=BrickStudio-Android.apk
else
    exit 2
fi
"$sdk/apksigner" sign --ks "$file" --ks-key-alias "$alias" \
    --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEYSTORE_PASSWORD \
    --out "$target" "${unsigned[0]}"
"$sdk/apksigner" verify "$target"
"$sdk/aapt" dump badging "$target" > "$RUNNER_TEMP/badging.txt"
grep "^package: name='org.pyrbf.studio' versionCode='4' versionName='1.0.0'" "$RUNNER_TEMP/badging.txt"
