#!/usr/bin/env bash
# Verify the exact APK returned to downloaders, after the signer has exited.
set -euo pipefail
for attempt in 1 2 3; do
    download="$RUNNER_TEMP/downloaded-$attempt"
    if gh run download "$GITHUB_RUN_ID" --name BrickStudio-Android --dir "$download"; then
        break
    fi
    test "$attempt" -lt 3
    sleep 10
done
unset GH_TOKEN
apk="$download/BrickStudio-Android.apk"
cmp BrickStudio-Android.apk "$apk"
sha256sum "$apk"
sdk="$ANDROID_HOME/build-tools/35.0.0"
"$sdk/apksigner" verify "$apk"
"$sdk/aapt" dump badging "$apk" > "$RUNNER_TEMP/download-info"
grep "^package: name='org.pyrbf.studio' versionCode='4' versionName='1.0.0'" "$RUNNER_TEMP/download-info"

previous="$RUNNER_TEMP/previous/BrickStudio-Android.apk"
if ! test -f "$RUNNER_TEMP/previous.apk"; then
    echo "::warning::Previous signed preview unavailable for the permanent-key upgrade."
    exit 0
fi
# Install the original signed preview, not the re-signed instrumentation copy.
echo "c701abb3d682808617f3ca664d340b04aca7cabca48fd7531b316d01b31c7fa4  $previous" | sha256sum -c -
"$sdk/apksigner" verify "$previous"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/avds"
emulator -avd studio -wipe-data -no-window -no-snapshot -no-audio -gpu swiftshader_indirect \
    -no-boot-anim -no-metrics > "$RUNNER_TEMP/update-emulator.log" 2>&1 &
trap 'adb -e emu kill || true' EXIT
timeout 180 bash -c 'until adb -e shell getprop sys.boot_completed 2>/dev/null | grep -q 1; do sleep 3; done'
test "$(adb -e shell getprop ro.kernel.qemu | tr -d '\r')" = 1
app=org.pyrbf.studio
adb -e install "$previous"
adb -e shell pm grant "$app" android.permission.BLUETOOTH_CONNECT
adb -e install -r "$apk"
adb -e shell dumpsys package "$app" > "$RUNNER_TEMP/installed-info"
grep 'versionCode=4 ' "$RUNNER_TEMP/installed-info"
grep 'android.permission.BLUETOOTH_CONNECT: granted=true' "$RUNNER_TEMP/installed-info"
echo "Signed preview updated in place and kept Nearby devices permission."
