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
    file="$STUDIO_TEST_STORE"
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
    # Android refuses an update signed with another key, so check the certificate of this one.
    certificate=9fc64b506b94a6e883c5de412aa7d449aac07dd0f542ffeb14d62f5fe021f03b
else
    exit 2
fi
"$sdk/apksigner" sign --ks "$file" --ks-key-alias "$alias" \
    --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEYSTORE_PASSWORD \
    --out "$target" "${unsigned[0]}"
"$sdk/apksigner" verify --print-certs "$target" > "$RUNNER_TEMP/certificate.txt"
if [[ $1 == release ]] && ! grep -q "certificate SHA-256 digest: $certificate\$" "$RUNNER_TEMP/certificate.txt"; then
    rm "$target"
    echo "::error::This is not the permanent Android key. People could not update their app."
    exit 1
fi
"$sdk/aapt" dump badging "$target" > "$RUNNER_TEMP/badging.txt"
version=$(sed -n 's/^version = "\(.*\)"$/\1/p' pyproject.toml)
grep "^package: name='org.pyrbf.studio' .*versionName='$version'" "$RUNNER_TEMP/badging.txt"
