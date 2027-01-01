#!/usr/bin/env bash
# Update the app over an earlier version, then run its tests in the release build.
# Use only the disposable emulator started by studio.yml.
set -euo pipefail
test "$(adb -e shell getprop ro.kernel.qemu | tr -d '\r')" = 1
app=org.pyrbf.studio
apk=android/build/outputs/apk
run() {
    adb -e shell am instrument -w "$@" "$app.test/androidx.test.runner.AndroidJUnitRunner" | tee "$RUNNER_TEMP/tests.txt"
    grep -q '^OK (' "$RUNNER_TEMP/tests.txt"
}

adb -e install "$apk"/debug/*.apk
adb -e install "$apk"/androidTest/debug/*.apk
run -e class "$app.OfflineTest#upgradeWorkspace" -e upgrade seed
# This build has a higher version and the same test certificate.
adb -e install -r "$RUNNER_TEMP/test-release.apk"
run -e class "$app.OfflineTest#upgradeWorkspace" -e upgrade verify
# An emulator can stall. Try once more before calling it a fault.
run || run
