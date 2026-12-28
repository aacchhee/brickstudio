#!/usr/bin/env bash
# Use only the disposable emulator started by studio.yml.
set -euo pipefail
test "$(adb -e shell getprop ro.kernel.qemu | tr -d '\r')" = 1
app=org.pyrbf.studio
apk=android/build/outputs/apk
runner=$app.test/androidx.test.runner.AndroidJUnitRunner
upgrade() {
    adb -e shell am instrument -w -e class "$app.OfflineTest#upgradeWorkspace" \
        -e upgrade "$1" "$runner" | tee "$RUNNER_TEMP/upgrade-$1.txt"
    grep -Fq 'OK (1 test)' "$RUNNER_TEMP/upgrade-$1.txt"
}

# The previous release has the same package ID but a different debug signer.
old="$RUNNER_TEMP/v0.2.1.apk"
curl -fsSL --retry 3 https://github.com/aacchhee/ev3-rbf/releases/download/v0.2.1/BrickStudio-Android.apk -o "$old"
echo "9d8458dbe7e3812149f18ccbb93c958416a2ad0c51d79451547daa9893d6a9ca  $old" | sha256sum -c -
adb -e install "$old"
if adb -e install -r "$RUNNER_TEMP/test-release.apk" > "$RUNNER_TEMP/legacy.txt" 2>&1; then
    echo "Unexpected signature match with the old test release"
    exit 1
fi
grep INSTALL_FAILED_UPDATE_INCOMPATIBLE "$RUNNER_TEMP/legacy.txt"
adb -e uninstall "$app"

# A distinct release build signed with the same test certificate can update in place.
adb -e install "$apk"/debug/*.apk
adb -e shell dumpsys package "$app" | grep 'versionCode=3 '
adb -e install "$apk"/androidTest/debug/*.apk
upgrade seed
adb -e install -r "$RUNNER_TEMP/test-release.apk"
adb -e shell dumpsys package "$app" | grep 'versionCode=4 '
upgrade verify
adb -e uninstall "$app.test"
adb -e uninstall "$app"

# Exercise the old native editor's persisted lesson through the WebAssembly migration.
# Both packages use the instrumentation signer on this disposable device.
if test -f "$RUNNER_TEMP/previous.apk"; then
    adb -e install "$RUNNER_TEMP/previous.apk"
    adb -e install "$apk"/androidTest/debug/*.apk
    upgrade previous
    adb -e install -r "$RUNNER_TEMP/test-release.apk"
    upgrade verify
    adb -e uninstall "$app.test"
    adb -e uninstall "$app"
fi
