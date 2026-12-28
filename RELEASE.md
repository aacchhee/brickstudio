# Brick Studio 1.0.0

Write EV3 programs in blocks or Python, in English, Norwegian Bokmål, German or Russian. This is the first app release from this repository. It follows v0.2.1.

## Before you update

**Android users upgrading from v0.2.1 or a test build should save every tab as a Python file outside the app first.** Use **Save code**, then check the files in Documents. Android rejects an update signed with a different key. If that happens, uninstall the old app only after checking your files, install this APK and use **Open code**. Uninstalling clears the workspace and settings.

- **Android** — Download `BrickStudio-Android.apk`. Use Android 7 or later with a current Android System WebView. Allow installation from the download source if prompted. Pair your brick in Settings and allow Nearby devices when you connect.
- **Windows** — Extract `BrickStudio-Windows.zip` into a new local folder and open the single `BrickStudio.exe` inside. The runtime is bundled, so no separate `_internal` folder is needed. Use a Windows PC with .NET Framework 4.8 or later. Windows may warn about an unknown publisher. If prompted, install Microsoft's [WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
- **Browser** — Open [Brick Studio](https://aacchhee.github.io/brickstudio/). Editing, **Check** and **Simulate** work offline. Both apps open **Build guides** inside the editor. At launch they check the published reader for updates in the background. If the site is slow or offline, the apps use the last cached reader or the copy included with the app. The drawings load as needed and the system can discard cached pictures. Use **Retry pictures** when back online. Following a source link opens the browser.

## Changes since v0.2.1

- Edit the student's own Python lines and keep comments when switching views. **Save code** adds the frame needed to run the file in VS Code.
- Use **Map ports** to compare a model with the connected brick. **Run on robot** checks required devices again before transfer, even for previously compiled code. Check wheel sides yourself.
- Use **Stop robot** (■ EV3) to stop a Studio lesson. **End simulation** (×) stops only the local replay. If the connection drops or Stop is unconfirmed, **press Back on the EV3**. A lost connection can leave a program running.
- Export completed measurements as CSV without changing the open lesson.

Both native apps still need real EV3 testing. Start with the wheels off the ground and keep the EV3 Back button within reach.

Brick Studio is free software under GNU AGPL v3 or later. It is not made or endorsed by the LEGO Group.
