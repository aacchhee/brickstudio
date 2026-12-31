# Brick Studio 1.0.0

Write EV3 programs in blocks or Python, in English, Norwegian Bokmål, German or Russian. This is the first app release from this repository. It follows v0.2.1.

## What’s new

- Open **Menu → Simulator** to try a program before you use the robot. Place the robot on a driving field with lines and walls, let sensor values change over time, or replay a CSV recording. Step through the run and see which block is active. A real robot can turn, brake and measure a little differently.
- Read NXT touch, light, ultrasonic and temperature sensors with the EV3. The new **temperature** block gives degrees Celsius.
- Use more of Python on the EV3: tables, dictionaries, sets, queues, pairs, text formats and a small numpy. The Problems bar explains what the EV3 cannot run.
- Choose in the wheels block which end of the robot is the **front**, and choose the channel of an infrared beacon.
- Test any infrared remote button for **pressed** or **released** on channels 1–4. Choose **while** or **until** on the repeat block. The EV3 allows extra time for the infrared sensor to change modes.
- Search a list, add its values, find the largest or smallest value, or drop decimals. If a block edit would rewrite your Python layout, you can cancel before saving.
- Notes and rests start at 120 BPM. Use **Set tempo** to change the speed of the music.
- Record selected lesson variables and event markers alongside sensor readings in one CSV file.
- Preview notes on the piano at the selected length and tempo, set A4 once for the tune, and adjust steering and speed in the new panel.
- On Windows, choose your paired EV3 from a list. **Advanced** still accepts the brick ID. Both apps keep the Bluetooth connection open for Run and Stop. Select the battery and **Disconnect** before switching devices.
- **Drive until** and **Run motor until** stop when their condition becomes true. If that never happens the robot can keep moving. Include a time limit and keep **Back** on the EV3 within reach.
- Both apps run the classroom editor and WebAssembly compiler locally, including on first launch offline. Bluetooth and file dialogs stay native. At launch the app checks for a compatible update to the editor, compiler and EV3 library together. It downloads changed files in the background and tries the complete bundle when you reopen the app. If the update fails to start, the app returns to a working copy. If the app stops answering while it starts, close it and open it again. It then looks for a corrected version first, so with internet this start can take up to a minute longer. After two consecutive hangs the app leaves a new update out until its files change. A version that worked before gets five tries. Closing the app normally keeps those tries. Your programs stay. If a version cannot read one of them, the program is put aside unchanged, and you can save it as a file or open it again later. Editing stays available offline.
- Open **Build guides** inside either app. Tap **← Editor** to return to the same lesson. Pictures load as needed. For a classroom without internet, open **Offline guides** in the reader and choose **Download all guides**. Check the remaining size first and keep the app open until it confirms completion. **Update guides** reuses saved pictures. **Remove downloads** keeps your programs. External source links still open a browser.

## Before you update

**Earlier preview users need to install the new Android or Windows app once.** The recorder uses a new format for sending programs to the brick runner. Older apps keep their working editor and compiler when the website offers this format. Future compatible updates still arrive automatically.

**Android users upgrading from v0.2.1 or a test build should save every tab as a Python file outside the app first.** Use **Save code**, then check the files in Documents. Android rejects an update signed with a different key. Install over an existing preview signed with the same key. If Android reports a signature conflict, check your backup before removing the old installation and use **Open code** after reinstalling. Uninstalling clears the workspace and settings.

- **Android** — Download `BrickStudio-Android.apk`. Use Android 7 or later with a current Android System WebView. Allow installation from the download source if prompted. Choose a new name when saving to avoid overwriting an existing lesson. Pair your brick in Settings and allow Nearby devices when you connect.
- **Windows** — Extract `BrickStudio-Windows.zip` into a new local folder and open the single `BrickStudio.exe` inside. The runtime is bundled, so no separate `_internal` folder is needed. Use a Windows PC with .NET Framework 4.8 or later. Windows may warn about an unknown publisher. If prompted, install Microsoft's [WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
- **Browser** — Open [Brick Studio](https://aacchhee.github.io/brickstudio/). Editing, **Check** and **Simulate** work offline.

## More changes since v0.2.1

- Edit the student's own Python lines and keep comments when switching views. **Save code** adds the frame needed to run the file in VS Code.
- Use **Map ports** to compare a model with the connected brick. **Run on robot** checks required devices again before transfer, even for previously compiled code. Check wheel sides yourself.
- Use **Stop robot** (■ EV3) to stop a Studio lesson. **End simulation** (×) stops only the local replay. If the connection drops or Stop is unconfirmed, **press Back on the EV3**. A lost connection can leave a program running.
- Export completed measurements as CSV without changing the open lesson.

Check the connection, wiring and Stop with your own EV3 before class. Start with the wheels off the ground and keep the EV3 Back button within reach.

Brick Studio is free software under GNU AGPL v3 or later. It is not made or endorsed by the LEGO Group.
