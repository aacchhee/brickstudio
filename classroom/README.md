# Brick Studio classroom

Use Windows or Android first. On one device you can build, write a lesson with
blocks or Python, simulate it, save it as UTF-8 Python and check its EV3 file.
The two editor views share one Python lesson. VS Code uses the
[Python workflow](../STUDIO.md). Its editor stays Python-only.

## Student page

1. [Open the classroom](https://aacchhee.github.io/brickstudio/) in its own tab.
   Allow the first online download to finish. Test a reload in airplane mode
   before relying on the cache. A school browser can evict site data.
2. Open **Build guides** and choose Enterprise or Discovery. To prepare for an
   offline class, select **Download guides for offline use** from the catalogue
   and wait for the confirmation. Switch off the EV3
   before checking the cables. The wiring table describes the classroom profile.
   Check your own model and its optional attachments.
3. Return to **Brick Studio** and try **Try an example - Play two tones**. Choose **Simulate**
   above the program. On a small screen this opens the virtual brick. The virtual brick shows 523 Hz followed by 784 Hz. Listen on an unmuted device.
   The progress bar, light, screen, angles and log follow the simulated timeline.
   Press the same button to stop a long preview. Open **Menu → Simulator** for
   [sensor timelines, CSV replay, wheel travel and driving experiments](SIMULATOR.md).
4. Switch between **Blocks** and **Python** inside Brick Studio. Python highlights syntax, suggests indentation and marks spacing problems without rewriting the lesson. **Save code** writes a
   UTF-8 `.py` lesson. **Open code** opens it on another device. **Check**
   builds the EV3 file and lists any problems.
   Both work offline without a brick.

## Check the actual cables

On the **Build** tab, tap **Ports** below any step to check the suggested connections for your version. The list opens automatically on the last step. You can close it again. The guide never reads the EV3. Its design credit opens the original instructions. A **YouTube** link, when available, opens the video externally.

In either **Blocks** or **Python**, open the menu and choose **Map ports** under **EV3 robot**. Choose a model and specify the actual connections. Switch off the EV3 before changing cables. Power it on and connect in Studio to read the ports, or enter them manually. The preset fills only required ports. Select optional accessories yourself, even after a scan. Confirm wheel sides and sensor directions yourself. The optional Python snippet is for the EV3 Models package. The editor leaves your program unchanged.

In **Virtual brick**, the angles and sensor inputs are simulated. The separate **Connected EV3** diagram shows the last device scan. Blue motor and green sensor icons mean a device was detected. A grey dash means empty. Amber means the device is starting, unknown or reporting an error. Tap a port to see its type. Choose **Refresh** after rewiring.

**Run** checks the actual devices used by a compiled lesson, including loops and conditional paths. If the program needs a motor on A and A is empty, reconnect the motor or edit the program and press Run again. No transfer or start occurs on that failed check. A standalone file and **Send** can still be prepared for a different brick. The EV3 continues to check devices during execution.

## Connect from Windows

1. Use the wrench tab on the EV3. Under Bluetooth, enable Bluetooth and Visibility.
   Leave iPhone/iPad mode unchecked. Close EV3 Classroom and other clients.
2. Open Windows Settings, Bluetooth & devices. If your brick is already paired,
   "Not connected" between sessions is normal. Otherwise use Add device,
   Bluetooth and choose your EV3. Confirm the pairing on both devices.
   See [LEGO's pairing instructions](https://www.lego.com/cdn/cs/set/assets/blt21a0c5c5ada89a8e/Bluetooth_Support_for_EV3.pdf).
3. In desktop Chrome or Edge, open the classroom directly. If the site asks for
   browser setup, keep the tab open online until **Reload Brick Studio** appears.
   It saves the current lesson in the browser before reloading. Select
   **Connect EV3** (the brick symbol in the top bar) and choose your paired brick or its outgoing Bluetooth COM port.
   Expect a battery percentage. Stop if the selected brick or result is unexpected.
   The operating system or browser may ask for access.

## Connect from Android

1. Use Chrome 138 or later. Enable Bluetooth and Visibility on the EV3 and leave
   iPhone/iPad mode off. Pair the brick in Android's Bluetooth settings. Disconnect
   any other app or computer using the brick.
2. Open the classroom in Chrome. **Connect EV3**, the brick symbol, stays in the top bar.
   If browser setup is still preparing, keep the tab open online. When the
   reload button appears, tap it and then choose **Connect EV3** again.
3. Select your paired brick and allow access if Chrome asks. Check for the battery
   percentage. Choose **Try an example**, **Play two tones**, then **Run on robot**.

After connecting on either platform, each button performs its action immediately. Any program
that **Check** accepts can run, motors included. Clear the path first, and
press **Back** on the EV3 to stop. **Run on robot** checks the
current program, sends it if missing or different, verifies it and starts it once.
**Send to robot** leaves it ready to run from File Navigation, PyRBF, Lesson.
Both use the same reserved file `PyRBF/Lesson.rbf`. Keep a copy of anything you
want to keep elsewhere. **Run from PC** sends tones one by one without copying a file.
Stay connected. After an interruption check the EV3 before trying again.

## Using the build guides

Use **Sets** to find a build for the equipment you have. **Core 45544 + extras** and **Home 31313 + extras** include builds that need just a few additional parts. For example, both sets contain a colour sensor. If the guide calls for one more, a spare or borrowed sensor works. A second EV3 brick counts as an additional set, even when it controls the robot remotely.

Every guide opens on **0 · Overview**. It shows the finished robot, what it can do, how hard it is to build and the **Base set** or **Base sets** for your version. Press **Start building** for step 1. A robot with only an original guide has no picture there: **Original guide** opens its maker's instructions, and **Our short notes** shows our notes. When the guide says “+ the parts below”, add the quantities under **Motors and sensors**, **Frame**, **Wheels** and any special assemblies. Options and substitutes are listed separately. Open **Part details** where available for more information. Changing guides leaves your code and actual wiring choices alone.

On the website, choose **Print guide · A4** on the overview for a paper copy or a PDF. Keep the full range for the overview, building steps and battery instructions, or choose the first and last sheets you need. Select **Print or save PDF**, then choose a printer or **Save as PDF** in your browser. Each step gets its own A4 sheet. **Print notes · A4** includes only the overview and our short notes. Follow **Original guide** for the maker’s instructions.

Tap an underlined part number to open a picture card. **Found in** lists all standard EV3 sets known to contain that part. For example, tap **95650** to see the colour sensor and its two sets. Optional motors and sensors also have clickable numbers in the suggested port list. Looking at a part leaves the program and wiring unchanged. A number in a black square gives the length of a beam or axle. Close the card to keep building at the same step. The pictures in these cards work offline.

On smaller screens, the arrow returns to the catalogue. The book opens **Build**,
the light bulb opens **Projects** and the stacked squares open **Variants** when
available. Tap the percentage to show the zoom controls. Tap the middle button
to reset to 100%.

Tap the coloured symbol beside the model name to read the status of this version.
At the last building step, every guide asks whether the build worked. Choose
**I built it** or **Report a problem**. For a problem, check the step number before
opening the report on GitHub.

### Enterprise and Discovery

Use the chapter buttons, step picker or arrows. Tap a parts list, detail or assembly
to enlarge it. **Full page** opens the original illustrated sheet. Browse with arrows,
page number, slider or thumbnails. Return to the steps on the selected page.
All eight illustrated pages per robot are included. On wider tablets the language
menu joins the guide toolbar. On narrower screens it stays in the classroom bar.
It updates the editor, tabs, chapter titles and step instructions in English,
Norwegian Bokmål, Russian or German. The original illustrations and Python stay unchanged.

Edit the [Quarto lessons](https://github.com/aacchhee/ev3-models/tree/main/studio/guides/lessons) once for Windows, Android and the
website. Both apps check the published reader at launch and keep a local fallback.
Illustrations load on demand through the system web cache. An open reader keeps
the same revision and step while the user switches between the guide and editor.
Each `.course`
uses a catalogue ID prefixed with `guide-`. Chapters contain numbered steps with
page and view coordinates. See the [source credits and licence](https://github.com/aacchhee/ev3-models/blob/main/studio/guides/lessons/README.md).

## Offline manuals

The [model inventory](https://github.com/aacchhee/ev3-models/blob/main/studio/guides/INVENTORY.md) lists the robot profiles, originals, assembly instructions and redraws. Wiring and source credits are included in the guide catalogue.
The website initially loads catalogue pictures and fetches other illustrations as
needed. **Download guides for offline use** saves the reconstructed guides and their
building pictures in the browser. For additional illustrated EV3Lessons manuals,
use the download control on the individual guide. Check offline access again
after a site update.

Choose a robot by its picture. Use **Back** or **Next** for one step at a time. Select the step count to jump anywhere in the build. **View this stage** shows the entire assembly for that group of steps. Tap a drawing to enlarge it. The picture download includes the step drawings. The guide suggests a port for each device. In the editor, check the wiring against your program.

Triple Torque has 50 steps. Flipper has 49, including the separate remote. For example, step 22 of Triple Torque shows LXF 19.4. The original numbers help teachers compare a detail with the source model. See the [plan for rotating assemblies](SIMULATION_PLAN.md#rotating-a-build).
Other manuals link to the original sources, including PDFs, videos and books.
The link at the bottom of the catalogue opens **More proprietary robots**. That page lists the original sources and a separate group of our own unfinished designs.
LXF models need a separate viewer or a teacher's own build images.

For an offline collection, use only material you may copy. Review the
[LEGO terms](https://www.lego.com/en-us/legal/terms-of-use),
[LEGO Education notice](https://education.lego.com/en-us/support/legal-notice/)
and the designer's terms before sharing material. Keep all credits. In
particular, [HOMI3 by Markus Böge](https://ev3lessons.com/RobotDesigns/instructions/HOMI.pdf)
uses [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
The collector renders pages to WebP, preserves page order and leaves sources
untouched. It does not log in or extract paid content.

Use a separate Python environment for the EV3 Models checkout and install its
requirements. Prepare local PDFs from that checkout as
`build/manuals/<id>.pdf` or numbered JPEG, PNG or WebP files in
`build/manuals/<id>/`. Pad numbers with zeros. Optionally give individual IDs.
Omit the IDs to process all matching local sources. Only the explicit
`--download` option requests the 48 public PDFs and three public picture sequences when missing.
Check skipped sources and use a new output filename for each edition.

```sh
python -m pip install pypdfium2==5.16.0 Pillow==13.0.0
python -m studio.guides.collect build/class.ev3book enterprise discovery
python -m studio.guides.publish build/class.ev3book build/reader --reader ../brickstudio/studio/dist/editor/build.html
```

The reader path assumes sibling checkouts and a completed Brick Studio build.
Open `build/reader/build.html` alongside its pictures directory for a
standalone offline copy. The pack and converted pages stay out of git and
CI. Regenerate the metadata with `python -m studio.guides.catalogue` after
editing the profiles or source tables.

## Build and check the site

Use Quarto 1.9.35, Node 22+ and Python 3.12 with the project requirements.
The build uses the current CTM Assessment bundle and records its archive digest. The Windows and Android apps display the reader in a sandbox inside the app.

```sh
git init .deps/ev3-models
git -C .deps/ev3-models fetch --depth 1 https://github.com/aacchhee/ev3-models.git 8b14a40096ba20030192496ccf53e5b5d62ca91f
git -C .deps/ev3-models checkout --detach FETCH_HEAD
python -m pip install -r requirements.txt .
npm --prefix studio ci --ignore-scripts
npm --prefix classroom ci --ignore-scripts
npm --prefix studio run build
python classroom/build.py
node classroom/test.cjs
python -m http.server 3000 --bind 127.0.0.1 --directory build/quarto/_site
```

The browser test uses installed Edge on Windows. On Linux install Chromium
with `node studio/node_modules/playwright/cli.js install chromium`. Visit
[localhost](http://127.0.0.1:3000/) for local development. The
[website tests](../.github/workflows/classroom.yml) use the site under
`/brickstudio/` with simulated serial I/O and an offline reload. They run by hand,
with **Run workflow**. A push gets the short check `node classroom/test-quick.cjs --third`.
Each push to `main` runs [Publish Brick Studio](https://github.com/aacchhee/brickstudio/actions/workflows/publish.yml).
It runs the short check with every guide, then deploys the checked files to GitHub Pages. To republish
a particular revision, run that workflow from `main` with its full commit SHA.
Students use the URL directly. They need no GitHub account, local
Python installation or brick. Student files and imported books stay on
the device. The information menu links to the deployed source, licences and changes.

By default the web build fetches the latest published
[CTM Assessment](https://github.com/Erasmus-CTM/ctm-assessment) bundle and logs its
SHA-256. To use a local archive for both builds, set `CTM_BUNDLE` to the
absolute path of `ctm-assessment.zip` before running `npm --prefix studio run build`
and `python classroom/build.py`. The site includes the bundle's source manifest and licences.

The classroom editor opens Python lessons with the local CTM file picker.
If the published bundle predates the picker, the build takes that one script
from the [ctm-libs source ZIP](https://codeload.github.com/Erasmus-CTM/ctm-libs/zip/8a3248888db91391d6a67f3fbe9c34b79871030f)
and verifies its SHA-256. For an offline build with an older `CTM_BUNDLE`,
also set `CTM_PICKER_BUNDLE` to the absolute path of that ZIP. A bundle
containing the picker needs no extra archive. The script is cached with
the editor. Studio checks the lesson locally and saves CSVs as downloads.

The build
checks the isolation worker's compatibility before adding a versioned offline
cache. The Studio iframe runs one Pyodide worker with the editor's checked
JSON methods. It parses student lessons as data. Browser serial I/O stays on
the main thread. Only the dedicated worker waits on shared memory. Its
in-memory ev3_dc package contains the pinned Python source for byte encoding
and file transfer, a reduced initializer, a disabled USB import and the licence.

[Web Serial over RFCOMM](https://developer.chrome.com/release-notes/138)
requires a compatible browser, an isolated secure page, local pairing and
user permission. School policy can block it. Desktop Chrome and Edge and
Android Chrome 138+ are bench targets. Safari and Chrome on iPad lack the
required [Web Serial interface](https://github.com/mdn/browser-compat-data/blob/main/api/Serial.json).
The first web preview played a sound lesson on a user-paired EV3. New actions have only offline coverage. Compare the battery, checked chime and
disconnect handling in each browser and native app before classroom use.
Record actual transfer time, tone spacing and the stop result for future
calibration. The practice brick neither models the radio nor measures motors.

A named setting such as `range_port = 4` is checked against input 4. If an
input number is calculated during execution, the brick checks the actual
input when the program reads it. Put fixed assignments at the top so
Studio can check them before a run.

## Record measurements

Connect the EV3. Open **Record data** in the robot menu or below the real
port readings on the virtual brick. Choose the channels, interval and time
limit. All channels start off. Selecting a motor reads its encoder without
assigning it a role.

- **Record only** starts a passive measuring program. The editor lesson
  stays untouched. Try moving a wheel by hand or holding a card in front
  of a sensor.
- **Run code and record** starts the current block or Python lesson. Clear
  the path. To include program state, select up to eight shared numbers or
  flags. The names on the right are CSV headings. For example, `power`
  appears as `v_power`. Use ASCII names. Blank cells mean the lesson has
  not assigned a value yet. False is 0 and true is 1. Reopen the dialog
  after editing to choose from the updated lesson.
  Select **Record markers** to record up to 1024 events, even with no
  variables selected. In Events, add **mark event** or write `robot.mark(2)`.
  Use whole codes from 1 to 16,777,215. The simulator shows the markers.
  On a normal run, the robot checks the code and continues.
  A marker records a software step. It cannot tell when a wheel really moved.
  In the CSV, samples have zeros in `event` and `event_seq`. Each marker
  gets its own row, sequence number and variable values. Its sensor fields
  are blank. The EV3 stops with an incomplete file if the buffer fills
  and another marker arrives.
  The EV3 ends the run when the lesson finishes or the recording
  limit is reached, whichever comes first. Back interrupts it and can leave
  an incomplete recording.
- When the EV3 finishes, open **Record data** and choose **Refresh**,
  then **Save CSV** beside the finished run. Reconnect and retry a failed
  download. The original stays on the brick. Recording files have a UTC
  start name and a matching completion file in PyRBF.

A program can carry its own recording settings in its first comment lines.
The dialog then opens with them filled in, in every version of Brick Studio.

```python
# record: 4 distance, B degrees, C degrees, 50 ms, 12 s, power_pct
# names: run1, run2, run3
# project: https://aacchhee.github.io/ev3-teaching/kjorelengde.html
power_pct = 15
```

- `record` lists ports with their measurement, the interval, the time limit,
  the variables and, if needed, `events`. The measurements are `touch`,
  `reflection`, `ambient`, `color`, `rgb`, `distance`, `temperature`, `angle`,
  `gyro_rate`, `proximity`, `degrees`, `speed` and `both`. Add a line such as
  `# record (trial = 2): …` above it for settings that apply while the code
  says `trial = 2`.
- `names` suggests what each recording is called. Students can change it.
- `project` names a page on the same website. The button **Send to project**
  then keeps the recording in this browser for that page, so nobody saves and
  opens a file. The page reads it from the IndexedDB database
  `brick-studio-recordings`. **Save CSV** is still there, for other computers
  and for the apps.

Link to such a program with `?program=`, for example
`https://aacchhee.github.io/brickstudio/?program=/ev3-teaching/robot/kjorelengde.py`.
Only Python files on the same website open. If the program is open already, its
tab comes to the front with the student's changes.

The EV3 buffers readings in memory and writes the CSV after stopping the
motors. It can finish without a Bluetooth connection. There is no live
graph or computer control loop. For longer recordings, check free space
and choose a slower interval if needed. Use the actual elapsed milliseconds,
including gaps. For example, a 50 ms request permits up to 240 readings
in 12 seconds. Sensor updates can be slower. The NXT ultrasonic and
temperature sensors have a new value about every 300 ms, so 500 ms is a
good interval for them. A temperature is saved with two decimals, for
example in the column `p1_temperature_C`. See the [channel and timing
reference](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/CAPTURE.md).
Recordings of three temperature sensors and of an infrared sensor worked on a
real EV3. Exact timing and transfer reliability still need classroom bench testing.
