# Brick Studio

A student can start with blocks on an Android tablet, convert the lesson to Python and carry the same file into VS Code. Windows and Android bundle the classroom editor and WebAssembly compiler locally. The Python library also works on its own.

**This is an early test version.** The website has run programs on a real EV3 (see [what was tested](#tested-on-a-real-ev3)). The current builds still need a real-brick check. Start with the wheels off the ground.

## First lesson

1. [Open the classroom](https://aacchhee.github.io/brickstudio/) in Chrome or Edge. **Build guides** includes the interactive Enterprise and Discovery lessons. For native apps, use the [Windows or Android build](https://github.com/aacchhee/brickstudio/actions/workflows/studio.yml). On Windows extract the ZIP to a new local folder and start `BrickStudio.exe` with the [WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) installed. On Android use a current Android System WebView. A tablet needs no PC service. In both apps **Build guides** opens inside the app in the chosen language. Tap **← Editor** to return to your program. Reopening the guides keeps your place until you close the app. See [installation and updates](RELEASE.md) before replacing a test APK.
2. The first lesson plays two tones. Tap **Simulate** above your program. On a small screen this opens the virtual brick. The log shows 523 Hz at 0.00 s and 784 Hz at 0.25 s. The virtual brick shows the tones and plays them if audio is available. **Check** should report 84 bytes without using the brick.
3. Tap **Python**, change 523 to 600, then tap **Blocks**. The first frequency changes to 600. If a line has no block equivalent, the editor reports the problem and keeps the text.
4. Pick **Try an example → React to a touch sensor**. Under **Virtual brick → Sensor inputs** choose port 1 and set Touch to Pressed. Simulate again. The screen should show Hello! and the log should show a tone. Try Released.
5. **New**, **Open code** and an example each open in their own tab. **New** and the examples open in Python or blocks, whichever you used last. Tabs appear with the second program. A dot marks changes not saved to a file. Select the open tab again to rename it. **Save code** saves the open tab under its name. **Open code** accepts the exported lesson or supported statements. The last workspace is also saved locally when the device permits it. Clear the local lesson or start fresh between students sharing a tablet.

Save Python lesson files as UTF-8 and keep them within 40,000 characters. A file saved from a program put aside can include all its blocks and tabs. The editor accepts up to 5,242,880 characters for this format. If a draft is too large to export as Python, **Save code** saves a Brick Studio file ending in `-studio.py`. Use **Open code** to recover the draft and shorten it before exporting to other Python editors. Windows and Android refuse oversized files and invalid UTF-8 before replacing the editor text. If a file is refused, keep the original and use a separate copy to change its encoding or shorten it.

Open **Menu → Simulator** to [try a moving obstacle, inspect wheel travel, replay a CSV or drive on a field](classroom/SIMULATOR.md). Save a named scenario separately from the lesson.

### Work across languages

Choose **English**, **Norsk bokmål**, **Русский** or **Deutsch** in the toolbar or the compact Menu. The choice stays on the device. The left categories, block labels, menus, examples menu, simulation controls, warnings and app prompts change language. The program, variable names, student text, comments and Python keywords stay as written. File and permission dialogs use the operating system language. Python's own message can appear in English below an uncommon problem.

For example, start with English blocks. Convert to Python, put `# min første lyd` above the first beep, select Русский and convert back to blocks. The start block should now read “при запуске программы”. Save the file from Blocks, switch back to Python, select Deutsch and save again. The two files should match exactly.

Studio saves Python files in UTF-8 with LF line endings. Code stays as the student wrote it, see [what the editor shows](#what-the-editor-shows-and-what-a-file-holds). Comment text stays in the source. A comment can move if a statement is rewritten, removed or split across lines. An orphaned comment goes before the next surviving statement or at file end. Comments are visible in Python and need no extra project file.

Use Python `#` comments for notes. Studio hides Blockly's **Add Comment** and **Disable Block** menu items. If an older workspace has a block note or a disabled block, Studio keeps the workspace and warns before simulation, compilation, playback, saving or conversion. Copy any notes and check the grey blocks before removing them to continue.

Try writing `import turtle`. After a short pause, a **Problems** bar appears under the code with a count. Open it to see each line, what is wrong and what to try. Select a problem to jump to its line. A syntax error is listed alone, because Python cannot read past it. Amber entries keep the program off the robot. In blocks, nothing appears while you build. **Check** makes the EV3 file without a robot and fills this list. **Run on robot** and **Send** check first too, and reuse that file while the program is unchanged. In blocks they outline the block and explain it in one sentence. **Check** also gives one amber tip that keeps nothing off the robot: when the last step starts a motor or a drive that keeps running, the program ends and the brick stops the movement at once. The tip suggests **drive until** or **run motor until**. `studio/problems.py` maps mistakes to codes, and `studio/locales` holds their explanations in all four languages. Conversion leaves your last valid workspace intact.

**Ask AI** beside a problem explains that one mistake. It uses the AI feedback of [CTM Assessment](https://github.com/Erasmus-CTM/ctm-assessment), with the service, model and key you enter in **AI settings** (the gear beside the globe on the website, in **Menu** in the apps). The key stays in your browser or app. Only a press on **Ask AI** or **Fetch models** contacts the service. **Copy prompt** mode contacts nobody. In blocks, the request contains the words on the blocks and no Python, and the answer points to blocks. Each build takes the newest CTM bundle. Set `CTM_BUNDLE` to a downloaded `ctm-assessment.zip` to build without a network.

You can still edit or save the source directly. Studio does not execute that text. Use VS Code for unrestricted Python and run only trusted files.

### Make things larger

Use the **− 100% +** control for the whole editor. Tap the percentage to reset. The app remembers 100, 125, 150, 175, 200, 250 or 300 percent on this device. On a keyboard use **Ctrl +**, **Ctrl −**, or **Ctrl 0**. In the apps, toolbar zoom stops increasing when the row needs room for Stop. System file pickers and Bluetooth dialogs follow device accessibility settings.

- The left category labels, their tap areas, block drawer, program, code, simulator, buttons and log all enlarge. Scroll the category column to reach My Blocks. Use the slider below a wide block drawer to scroll sideways.
- At high zoom or on small screens use **Menu** to reach lesson tools. **Hide block list** hides the left column, and **Show block list** brings it back. Close the preview with **×** or **Esc**.
- Pinch the workspace, or use the separate **− Fit +** buttons to adjust only the block view. **Fit** brings a large program back into view.
- In Python, Tab indents. Press Esc then Tab to leave the editor or Shift+Tab to go back. The status bar announces errors and results. Complete screen reader and keyboard-only block editing have not been established.

## VS Code

Open this checkout in VS Code with the Python extension. In a Windows terminal, create an environment and install the package from the repository root.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -e .
```

Select `.venv\Scripts\python.exe` with **Python: Select Interpreter**. The installation includes the EV3 library and the Studio lesson API. No Node, Android SDK, WebView or desktop app is needed for Python lessons. Open a saved lesson anywhere using this interpreter.

```python
from studio import classroom, ClassroomRobot


@classroom
def lesson(robot: ClassroomRobot):
    robot.volume(20)
    if robot.pressed(1):
        robot.beep(523, 0.15)
    else:
        robot.beep(330, 0.15)


if __name__ == "__main__":
    lesson.run()
```

### What the editor shows and what a file holds

1. The editor shows only the student's own lines, whether the program starts in blocks or in Python. The frame above (import, `@classroom`, `def lesson` and the last two lines) is never added there.
2. A pasted or opened program that has a frame of its own keeps it.
3. After a visit to the blocks, only lines that were changed there are written anew. Comments, blank lines and quotes stay. If a program can't be kept that way, Studio says so before it switches to blocks. These are programs that give a list to a function, that give back several values or a list, or that use one name for different things in a function and outside it. If a change in blocks does not fit into the text for another reason, Studio asks before switching back to Python or saving a rewritten file. You can keep editing blocks, or accept the rewrite with your comments. [keep.py](studio/keep.py) does this and reads its result again, so the text always means the same as the blocks.
4. **Save code** puts the frame around the program, so that the file also runs here. Brick Studio takes it off when it opens the file.

**Run Python File** executes all top-level code in the file. Use it only for trusted scripts. To read a student's file as a lesson, use **Simulate the current Studio lesson** in Run and Debug from this trusted checkout, or use the installed environment in a terminal.

```powershell
python -I -m studio my_lesson.py
python -I -m studio my_lesson.py --save my_lesson.rbf
```

The first command prints a simulation. The second writes a local file for a compatible lesson. Neither opens a connection. Keep `-I` so Python starts in isolated mode and leaves the working directory and `PYTHONPATH` off its import path. Without isolation, names such as `studio.py`, `random.py`, `robot.py`, `logic.py`, `motion.py` and `sensors.py` can hide installed modules. Python can even load a local `studio.py` before Studio starts. Keep student files outside the installed checkout.

The decorator requires source on disk. To try a timeline in a separate Python script, import a trusted lesson and supply a virtual touch at 0.2 s.

```python
from my_lesson import lesson

print(lesson.simulate({"touch1": [[0, 0], [0.2, 1]]}, seconds=3))
```

A lesson that reads only once at startup will see the initial value. Use a wait or an event to observe the change. Each input accepts a number or time-ordered pairs of seconds and value. Use `touch1`, `angle2`, `gyro_rate2`, `reflection3`, `ambient3`, `color3`, `distance4` (millimetres), `temperature1` (°C) or `button0`. Substitute the actual numbered sensor port. Missing values start at zero, a temperature at 20.

## Block coverage and boundaries

The reference is the 2020 [EV3 Classroom Coding Blocks Visual Overview](https://uploads-ssl.webflow.com/5d45ab770ae4a12ae3df8293/5fb986e6e5e1d8c99373670d_EV3%20Classroom%20Coding%20Blocks%20Visual%20Overview.pdf). The [catalogue](studio/catalog.py) is the definitive list of 123 operations, including convenience blocks. Twelve of them, such as `robot.move` and `robot.wait_touch`, stay out of the menu because a newer block does the same. Python still knows them, and they still open as blocks. Studio uses its own labels, image symbols and tone presets. It does not include LEGO's media library or import Classroom project archives.

| Palette | In the menu | Offline behavior |
| --- | ---: | --- |
| Motors | 10 | Running until a condition, timed or measured movement, turning to an angle, ports, direction, speed, power, stop settings, encoder reset and readings |
| Movement | 8 | Driving until a condition, wheel selection, steering and tank moves, start, stop, speed and braking |
| Display | 8 | Temporary and persistent images, line or coordinate text, lines, dots, clear and status light |
| Sound | 7 | Four local effect presets, timed and continuous tones, note names, stop and volume |
| Events | 12 | Start, sensor and timer edges, conditions, messages and recording markers with `robot.mark(code)` |
| Control | 9 | Wait, repeats, forever, until or while, branches and stopping stacks |
| Sensors | 25 | Color, raw color, reflection and calibration, ambient, infrared nearness, remote buttons and beacon, touch, distance, NXT temperature, gyro, buttons and timer |
| Operators | 17 | Arithmetic, comparisons, logic, random, strings, rounding, maths and the larger or smaller of two values |
| Variables | 14 | Variables and one-based list operations, with search, sum, largest and smallest |
| My Blocks | Your own | Make a block with named inputs, use it anywhere and give a value back |

Each program starts with one or more event stacks. Use **Events → when program starts** to anchor a new stack. Snap a rounded reporter into a value field. A loose block produces an error instead of disappearing. Choose **My Blocks → Make a block** to name a rainbow block and its inputs. Each input gets a slot of its own, and a rounded reporter to use inside the definition. The pencil on the definition changes the name or the inputs, and every use follows. A block that gives a value back is round.

Both views serialize to the same lesson. A block of your own is a function: `def drive_square(side, speed):` and `drive_square(20, 50)`. Multiple stacks use `with robot.start():` and other event methods. Advanced `@brick_lesson` and model programs still use the original library directly.

### Python that runs on the EV3

[reader.py](studio/reader.py) reads the text without running it. Students can write ordinary beginner Python:

| Part | What works |
| --- | --- |
| Names and maths | `=`, `+=` and the other short forms, `a, b = b, a`, `+ - * / // % **`, `round`, `abs`, `min`, `max`, `sum`, `int`, `math.sqrt`, `math.sin`, `math.atan2`, `math.pi` and more, `math.gcd`, `pow(a, b, n)`, `random.randint`, `random.choice`, `random.gauss`, `& \| ^ ~ << >>` for whole numbers |
| Choices | `if`, `elif`, `else`, `and`, `or`, `not`, `0 < x < 5`, `a if test else b`, `in`, `any` and `all`, `is None`, `assert` |
| Loops | `while` with any condition, `for` over `range`, lists, text in quotation marks, `enumerate`, `zip` and `reversed`, `break`, `continue`, `else` after a loop |
| Functions | `def` with inputs, standard values, named inputs, local names, `global`, and `return` with one or several values or a list. A function takes the same inputs as its My Block. |
| Lists | `[1, 2]`, `x[0]`, `x[-1]`, `x[1:3]`, `[2 * n for n in x if n > 3]`, `append`, `insert`, `pop`, `remove`, `sort`, `reverse`, `extend`, `index`, `count`, `len`, `sorted`, `sort(key=len)` |
| Tables | `[[1, 2], [3, 4]]`, `m[i][j]`, `append`, `extend`, `pop`, `for x, y in m`, `[[0] * 3 for i in range(4)]`, `sorted(m, key=lambda r: r[0])` |
| Dictionaries | `{"red": 1}`, `d[key]`, `in`, `get(key)`, `get(key, 0)`, `pop`, `del`, `for key, value in d.items()`, `keys`, `values`, `update`. The values can also be lists: `g["a"].append(3)`, `for key, items in g.items()`. Sorted by value: `sorted(d.items(), key=lambda e: e[1])` |
| Sets | `{1, 2}`, `set()`, `add`, `remove`, `discard`, `update`, `in`, `\|`, `&`, `-`, `<=`, `{x % 3 for x in a}` |
| Pairs | `(2, 3)` in a set or as a key: `seen.add((x, y))`, `(x, y) in seen`, `came[(x, y)] = 5`, `for x, y in seen`, `path.append((x, y))` |
| Queues | `deque` from `collections`: `append` with `pop` as a stack, `append` with `popleft` as a queue |
| Smallest and largest | `min(names, key=len)`, `max(d, key=d.get)`, `min(x, key=lambda a: abs(a - 5))` |
| A small numpy | `np.array`, `zeros`, `ones`, `eye`, `+ - * / **`, `@`, `.T`, `np.linalg.solve`, `np.linalg.inv`, `sum`, `mean`, `min`, `max` |
| Text | `"a" + b`, `str()`, f-strings with formats such as `{x:.1f}` and `{x:02d}`, `s[1]`, `s[1:3]`, `len(s)`, `for c in s`, `s.split()`, `s.split(",")`, `"a" in s`, `int("12")`, `float("1.5")` |
| Output and time | `print` writes on the EV3 screen, which scrolls. `time.sleep` waits. |
| Whole files | `import` of `collections`, `math`, `numpy`, `random` and `time`, `@classroom`, a `main()` function and `if __name__ == "__main__":` |

`max(1, speed)` and `min(1, speed)` share one block under **Operators**, with **larger** and **smaller** in its menu. `max(a, b, c)` opens as one block inside another. `max(-100, min(100, speed))` keeps a number between two limits.

Under **Variables**, `3 in scores` is **is in**, `scores.index(3) + 1` is **position of**, and `sum(scores)`, `max(scores)` and `min(scores)` share one block with a menu. Blocks count list positions from 1 and Python counts from 0, so a plain `scores.index(3)` opens as the position minus 1. **position of** stops the program when the value is not in the list. `int(x)` is **without decimals** in the maths block.

Two things can change when blocks become Python, so that the text means the same. A list that no block fills gets a line that makes it, `robot.delete_all('scores')`. And there is one rule for names: a name stays if the text means the same with it, and otherwise one of the two things with that name gets a number. A block of the student's own called `max` becomes `max_2` if the lesson also uses **larger of**. Brick Studio reads the text back to decide this, for variables, lists, blocks and inputs alike. `tests/test_studio_names.py` goes through the combinations.

A function can change a variable or a list that the same line also uses, as in `total() - scores.pop()`. Brick Studio compares the order of work with Python's. If the EV3 would need another order, it asks for a line of its own for the value. `tests/test_studio_values.py` compares such lines with Python.

In calculations yes counts as 1 and no as 0, as in Python. **change by** adds text to text. **and** and **or** answer yes or no, so the text has `bool(a or b)` where Python itself would give one of the two values.

Some of these have no block: `print`, `break`, `continue`, `**`, `a if test else b`, number formats, a `return` in the middle of a function, sorting a list or counting in it, tables, looking something up in a dictionary, dictionaries of lists, single letters of a text, `None`, `assert`, bit operators, `math.gcd`, `math.atan2` and numpy. They run in the simulation and on the EV3. The Blocks view cannot show them, so the lesson stays in Python.

These do not run on the EV3 and are explained in the Problems bar: `class`, lists inside tables, sets or tables inside dictionaries, `try`, `input`, files, functions that call themselves, sorting text by its letters, three values in a set or as a key, and other modules.

Every row of a table has the same length. The keys of a dictionary are all numbers, all text or all pairs, and its values are all numbers or all text. A pair in a set or a key has two whole numbers from −2047 to 2047, or two texts. All lists in one dictionary hold up to 1,000 values together. Sets keep the order in which the values came, where Python has no fixed order. Searching a large set or dictionary takes longer, because the EV3 looks at one value after the other. A list, a table, a dictionary or an array holds up to 1,000 values. A row that is taken out of a table is a copy on the EV3. Where that would give another result than Python, the Problems bar asks for `list(m[0])`. Slices such as `M[:, 0]`, random arrays and eigenvalues have no counterpart on the EV3 and are explained there, too. The [compiler design](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/DESIGN.md#tables-dictionaries-and-arrays) lists everything. Tables and arrays have not been timed on a real EV3 yet.

A few results differ from Python on a computer. Numbers have about seven digits. Whole decimals print without `.0`. `True` and `False` are 1 and 0. The name in a `for` loop that runs zero rounds gets a value anyway.

**Repeat until** has a menu with **until** and **while**. Until stops when the condition becomes true, and while goes on as long as it is true. Both check the condition before each round. In Python they are `while not …` and `while …`. The Blocks view shows `while not x` as **until** x and `while True` as **repeat forever**.

The remote block under **Sensors** asks about one button of the infrared remote: red up, red down, blue up, blue down or the beacon at the top. The second menu is **pressed** or **released**, as in the block for the EV3 buttons. A button also counts as pressed while a second one is held, so the red side can steer one motor and the blue side another. Put the block into **when** to start a stack each time a button is pressed or released. The two other menus are the port of the infrared sensor and the channel of the remote. In Python this is `robot.remote_is('red up', 'pressed', 4, 1)`. Leave out the rest for pressed, port 4 and channel 1. `robot.remote(4, 1)` still gives the sensor's own number from 0 to 11. In a simulation, open **Sensor inputs** and choose the port to press a button. This block has not been tried with a real remote yet.

The two beacon blocks give the **direction** and the **distance** to a remote whose beacon is on. They have the same channel menu, so the robot can tell up to four remotes apart. In Python this is `robot.beacon_heading(4, 1)` and `robot.beacon_distance(4, 1)`. Without a beacon on that channel the direction is 0 and the distance −1. A beacon works up to about 2 m. Farther away, and with the beacon behind the sensor, the distance is 100, and the direction then means nothing. A simulation starts that way until you set the values under **Sensor inputs**. The infrared sensor needs about a second to change between nearness, buttons and beacon, so a loop that reads more than one of them on the same sensor is slow.

**NXT sensors** plug into the EV3 and use the same blocks. Touch, reflected and ambient light, and distance take the NXT or the EV3 sensor. The NXT light sensor sees no colors, and its percentages differ from the EV3 sensor, so choose the limit again after a swap. The NXT ultrasonic sensor counts whole centimetres. Both show 255 cm when no echo comes back. The **temperature** block is for the NXT temperature sensor and gives degrees Celsius with decimals, `robot.temperature(1)` in Python. The EV3 gets a new distance or temperature from an NXT sensor about three times per second. The NXT light, ultrasonic and temperature sensors gave sensible readings on [a real EV3](#tested-on-a-real-ev3). The [library](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/SENSORS.md#nxt-sensors) has the details.

Choose a sensor port from **1–4**. You can also drag a variable into the port socket to use the same port in several blocks.

Tap a note to open the piano. **Change note** edits the current note. **Play a tune** adds a new block for each key you play, just after the current block. Choose **1/2** once and every key adds a half note until you select a different length. Tapping and holding give the same duration. A note block measured in seconds keeps its duration for each new note. **Rest** adds a pause. **⌫** takes the last added block away. **✓** or Esc closes the piano. With a mouse you can also type the name straight into the note. By touch, tap the name in the piano.

A note is a letter with its octave, such as `C4` or `G♯5`. Use `#` or `♯` for a sharp and `b` or `♭` for a flat. Python uses the same names, as in `robot.note('G#5', 0.5)`. The EV3 plays notes from C4 to D♯9. Write the name in the note itself. A variable or a list can't hold a note name yet. Older programs with MIDI numbers, such as `robot.note(60, 0.5)`, still work, and their blocks show the names. [notes.py](studio/notes.py) translates names for the simulator and the EV3.

Notes and rests start at **120 beats per minute** (BPM). Use **Set tempo** only when you want a different speed. It changes the notes and rests that follow. At 120 BPM, a quarter note (¼) takes half a second. An eighth note (⅛) takes a quarter of a second. The longest are 1½, 2 and 4 whole notes. A dot adds half the length again. Each note can last up to 60 seconds. A wait lets an ongoing tone continue. Use **stop all sounds** first for silence.

**Move all notes so that A4 = 440 Hz** shifts the whole scale. Every note after it follows, and the block shows how many semitones that is. At 494 Hz a tune sounds two semitones higher, at 880 Hz one octave higher. Tones in Hz stay as they are. In Python this is `a4_hz = 494`.

The piano previews the selected note length using the preceding tempo, or 120 BPM by default. Use Simulate for values calculated at run time.

These Sound shortcuts use the same operations as other blocks. Python shows the names `tempo_bpm` and `a4_hz` and the duration in seconds (for example, `60 / tempo_bpm`). Brick Studio supplies the initial `tempo_bpm` for these durations when you run the lesson. The former blocks **set pitch**, **pitch** and **frequency** are no longer in the drawer. Programs that use them still open and sound the same. Use **Simulate** or **Run on robot** for these calculations. Direct Bluetooth playback supports simple sound commands with fixed values.

In a number field, type either `0.75` or `0,75` for three quarters of a second or a turn. Use no thousands separators. Python uses a decimal point.

**Run to** uses an angle measured from the counter’s zero. **Run by** adds an amount to the current angle. Starting at 90°, running **to** 180° ends at 180° and running **by** 180° ends at 270°.

**One full turn is 360°.** Choose degrees or turns before entering the amount. You can enter fractions, negative numbers or variables. Switching the unit or reference point keeps the number in the block. The EV3 program rounds the resulting target to the nearest whole degree. The simulator uses the fractional target during motion.

In Python, `robot.motor_to('D', 360, 15)` runs motor D to 360° at 15% speed. `robot.motor_to('D', robot.degrees('D') + turns * 360, 15)` runs it by the number of turns stored in `turns`. When opened in blocks, an expression that adds an amount to the same motor’s counter selects **by**. Multiplying that amount by 360 selects turns.

**Drive until** and **run motor … until** hold their own stop condition. They come first in their menus, under **Stops by itself**. Blocks that start a motor and let the program go on stand below, under the name of the block that stops them.

- Drop any condition into the slot. An empty slot goes back to touch sensor 1.
- If the condition is already true, nothing moves.
- If it never comes true, the motors go on until **Stop** or **Back**. For a time limit use **reset timer** first and add **or timer > 10** to the condition.
- Speed and steering are read again on the way. With a sensor in the steering slot, one block follows a line. The EV3 gets a new command only when the whole speed or steering in it changes.
- The EV3 may not notice a blocked or unplugged motor during this block. With a fixed speed and steering it does not. With a calculated one, the next new command finds an unplugged motor and ends the program. Watch the robot and be ready to press **Stop** or **Back**.
- The wheels chosen when the drive starts are used until it ends, also if another stack chooses other wheels meanwhile.
- If another stack stops this one, the motors go on until a stop block or the end of the program.

In Python they are `robot.drive_until(robot.color_is(3, 'black'), 0, 25)`, with the condition, steering and speed, and `robot.motor_until('A', robot.pressed(1), 25)`, with the motor, condition and speed. A line follower is `robot.drive_until(robot.pressed(1), (robot.reflection(3) - 40) * 0.6, 25)`. Steering has the same sign and range as in the block.

### Which way is forward on BOBB3E?

**Forward is toward the infrared sensor and forks.** On BOBB3E the motors are mounted so that positive motor speed moves the brick end first. Put the block for the left and right motor from **Movement** below the start block and choose **B**, **C** and **↑−**. Positive speed in the Movement blocks then goes toward the forks, and the **up arrow** means forward. Blocks in **Motors** always use the motor's own direction. Changing the left and right port order alone cannot reverse a straight drive.

Start with the wheels off the ground, gears clear and the EV3 **Back** button within reach. Confirm that the large motors are on B and C and the infrared sensor is on 4. Leave the fork motor on A alone.

1. Put **Movement → drive until** below the block for the left and right motor. Use steering **0** and speed **15%**.
2. Replace the touch condition with **Operators → or**. Drop **<** onto the first truth value and **>** onto the second. Drop the infrared distance from **Sensors** into the first comparison and the timer into the second. The finished condition reads **IR distance on 4 < 20 or timer > 2**. IR distance is a relative reading from 0 to 100.
3. Choose **Check**. With a card close enough to read below 20 before Run, the wheels should stay still. Start again with the sensor clear and bring the card close after one second. Both wheels should stop. The timer stops them after about two seconds even if the sensor misses the card. Press **Back** immediately if movement is unexpected.

Other builds can mount the motors differently. Check the wheel direction on a stand before setting a robot on the floor.

### Steering and speed

Choose the left and right motors while looking toward the front of the robot. In the wheels block, **↑+** means positive motor speed drives forward. Choose **↑−** when negative motor speed drives forward. The arrow shows the path as seen facing that front. Positive speed in Movement means forward in either case. The simulator reports the speeds at the motor shafts. Motors blocks keep each motor’s own direction.

In Python, write `robot.wheels("C", "B", "turned")` for **↑−**. Use `robot.wheels("C", "B")` for **↑+**. A later wheels block sets the ports and front for the next move. **Map ports** can suggest a pair and front in the Movement menu. Check the choices before driving. Existing blocks keep their own settings.

**Steering** is a number without units. At positive speed, 0 drives straight, negative values turn left and positive values turn right. At −50 or +50 the inside wheel stops. At −100 or +100 the wheels turn in opposite directions and the robot spins in place. Speed is a separate percentage.

The Python method for a timed drive uses the opposite sign and twice the magnitude. A block with steering −25, speed 30 and two seconds exports as `robot.drive(2, speed=30, turn=50)`. Tests compare the compiled bytes against the original library.

| Target | What it does |
| --- | --- |
| **Simulate** | Runs all categories with virtual time. A step the virtual brick cannot do is outlined and explained. Estimates motor angle at 10 degrees per second per speed point. Power and speed share this model. No inertia, traction, resistance or real timing guarantee. The default 10 s preview can be extended to 60 s. |
| **Check** | Builds the EV3 file. Every block in the palette compiles. Simple lessons use the existing EV3 compiler. Lessons with several stacks, events, decimals, text, lists, drawing or motors that keep running use [native.py](studio/native.py). |
| **Run on robot** | Checks any program that **Check** accepts, motors included. Uploads if missing or different, verifies the copy and starts it once. The apps show the reported error and the affected port when available. A lesson from Studio that is still running is replaced. Any other running program is left alone. A lesson with events or **forever** keeps running after Studio stops watching. |
| **Send to robot** | Checks or replaces the same file without starting it. |
| **Run from PC** | Sends finite tones directly over Bluetooth. On Android this is **Run from tablet**. No file transfer. |

After **Connect EV3** (the brick symbol, which then shows the battery level), the physical buttons act immediately. The first two use
`../prjs/PyRBF/Lesson.rbf` and can overwrite it. **Run from PC** only plays
sounds and waits. Clear the path before running motors, and press **Back** on the EV3 to stop.

The Windows app opens maximized so the status bar stays in view. If you move or resize the window, double-click its title bar to see Check results and connection messages at the bottom.

On Windows, choose your paired EV3 by name and check the ID if several have the same name. The last successful choice is selected when available. For a missing brick, open **Windows Bluetooth settings**, pair the EV3, then select **Refresh** in Studio. **Advanced** lets you enter the ID from **Settings → Brick Info** on the EV3. Press Enter or select **Connect**.

On Windows and Android, **Connect EV3** keeps the verified Bluetooth connection open for reading ports, Run and Stop. Tap the battery and choose **Disconnect** before using another device. Disconnecting does not stop a running program. After a lost connection, press **Back** on the brick, then connect again. Connecting never repeats a Run.

Use **Map ports** to check your wiring. A scan reads the sockets without driving motors or changing the lesson. Check left and right yourself. **Run on robot** checks the required devices again, including for cached programs. A mismatch stops transfer.
Use **Stop robot** for a Studio program. The top bar shows **Stop**, or a square marked **EV3** on small screens. **End simulation** (×) stops only the local replay. If stopping is unconfirmed or the connection drops, press **Back** on the EV3 immediately. The program can keep running without a connection. See the
[connection guide](classroom/README.md#connect-from-windows).

### How long can a loop run?

**Repeat until**, `while` and **forever** run until their condition or the program ends them, like in Python. If the condition never comes true, the loop goes on until stopped with **Stop** or **Back** on the EV3.

In the published EV3 firmware, **Back** stops the program and the menu program then stops all motors. The lesson cannot block it. A test on a real EV3 confirmed it, also for a loop without a pause. The page then says that the program was stopped on the EV3.

The simulator adds 20 ms to each round of a loop that watches a sensor or the timer and has no wait of its own. A loop that only calculates takes no time in the simulation and a few milliseconds on the EV3. The simulator stops after 1,000,000 steps and names the step.

The separate [Python library](README.md) keeps its limit of 100 rounds for `@brick_lesson`. A simple lesson can command at most 100 drives in total.

Two [brick limits](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/DESIGN.md) can stop a simple lesson even when a preview succeeds. Measured drives have a 10 s deadline, and runtime integer expressions must stay between −32,767 and 32,767.

### How larger lessons run on the EV3

[native.py](studio/native.py) gives each stack its own EV3 thread. One more thread checks event conditions about 100 times a second, and another stops everything when a step fails and shows why. The simulator follows the same rules:

- An event starts its stack when the condition becomes true. It is ignored while that stack is still running. A repeated message starts its receivers again from the top.
- A lesson with events runs until **stop exit program** or the **Back** button. Other lessons end when all stacks have finished. Motors brake, then release after 0.8 s.
- Numbers are 32-bit decimals up to 1,000,000,000, shown with six digits. Dividing by zero or leaving that range stops the lesson with **Arithmetic error**.
- A variable or list holds either numbers or text. Text is cut at 250 characters. The screen font only has English letters, so ø becomes o and Russian is spelled with Latin letters.
- Lists hold up to 1,000 items. My Blocks may call each other but not themselves. Each call is copied into the program, so a long function used in many places makes a larger file.
- The EV3 cannot play below 250 Hz or above 10,000 Hz. The six images are drawn with lines and circles.
- **Hold** brakes like **brake**, because the standard firmware has no command that keeps correcting the position.
- Tones and timed moves can overlap. A new command for a motor replaces the one before, also from another stack.

A simulation that reaches its time limit may still have active events. It always stops virtual outputs. Additional bounds are 2,000 blocks, 24 nested levels, 64 simultaneous stacks, 500 displayed trace events.

Every block has run in the EV3's published firmware source, built for a PC with simulated motors and sensors, and was compared with the simulator. Do not retire Classroom on the basis of these offline checks.

### Tested on a real EV3

On 26 December 2026 these programs were sent from the website to one EV3 with the core set sensors. The motors were loose, not in a robot.

- **Connect EV3** and **Run on robot**, from blocks and from Python
- Tones, `print`, a `for` loop and a function of the student's own
- A `while` loop that waits for the touch sensor
- Motors B and C, one exact rotation forward and back, and stopping
- The **Back** button, also in a loop without a pause
- Gyro angle, colour together with reflected light, distance
- Three stacks at the same time, with a light, a sound and an image

On 28 December 2026, BOBB3E played notes and drove on both Android and Windows previews. Windows found the paired EV3 and Stop silenced a delayed note. Reconnecting after Disconnect was intermittent. On Android the infrared sensor stopped the drive when a card came close, Stop silenced a delayed note, empty port D triggered a warning and the CSV showed the changing infrared reading. Repeat the checks on the release builds.

On 31 December 2026 the NXT light, ultrasonic and temperature sensors were read on a real EV3. Reflected light gave 20 on black and 50 on white. Distances were reasonable up to about 200 cm and then went to 255, as with nothing in front. Without a proper wall the distance jumps between values. Two NXT ultrasonic sensors at once stayed steady and correct side by side, at 90° and back to back. Three NXT temperature sensors showed the same temperature and rose when held in a hand. **Record data** saved all three, and the downloaded CSV shows the one in the hand getting warmer. The infrared sensor told two beacons on channels 1 and 2 apart at the same time, up to about 2 m. The [log of tests](https://github.com/aacchhee/ev3-libs/blob/main/BENCH.md#log-of-tests-on-a-real-ev3) has the numbers. Three ultrasonic sensors in a closed box and the buttons of the remote still need a try.

If the gyro angle changes while the robot stands still, unplug the gyro sensor and plug it in again without moving the robot.

### Symbols on the blocks

Choose **Menu → Block symbols** for the illustrated key. **Connected EV3 → Block symbols** opens the same key with the detected port numbers and motor sizes. The port grid and blocks use the same device drawings. For a comparison, release your finger anywhere over the true or false placeholder.

A symbol stands for a thing, such as a motor, a sensor, a speed or a sound. A word stands for the action. The blocks stay short and look almost the same in every language. The full sentence is one step away: hold the mouse over a block, or press and hold it by touch. Screen readers get the same sentence.

A move has two lines. The first says when it stops, the second gives direction and speed. Tap one of these to open the panel below the program:

- Drag the arrow to choose the path of the robot, or tap one of the seven directions. The dotted lines are the paths of the wheels.
- Choose the speed with the slider or a gauge, then **forward** or **backward**. A motor turns **clockwise** or **counterclockwise**.
- Tap the number itself to type another value. With a mouse you can also type straight into the block.
- The arrow keys move the arrow and the slider. **✓** or Esc closes the panel.

A variable or a calculation still fits into every slot. The symbol then stands in front of it. Colors show as dots, with their names in the open menu and in the full sentence.

[symbols.js](studio/web/symbols.js) draws the symbols and [drive.js](studio/web/drive.js) is the panel. In the YAML files, `blocks` holds the full sentence and `symbols` the short label. `{motor}` in a label places a symbol, and `\n` starts the second line. The validator checks that all languages use the same symbols and inputs.

## Building and reviewing

The four [YAML files](studio/locales) share the sections `groups`, `blocks`, `symbols`, `legend`, `choices` and `ui`. Keys are stable identifiers. Each block input appears once as `%1`, `%2`, etc. Translators may reorder these placeholders. On `motor_to`, `%4` is the unit dropdown and `%5` is the reference-point dropdown. The [build validator](studio/localize.cjs) checks the key sets and placeholder signatures against [catalog.py](studio/catalog.py) and the English interface strings, then packages local translations and Blockly's messages. To add another language, register its locale in the validator, supply the matching Blockly messages and YAML file, and extend the language tests.

Edit model instructions using the [step plan standard](https://github.com/aacchhee/ev3-models/blob/main/STEP-PLANS.md) in ev3-models. Regenerate and check the reader before staging it.

The packaged editor runs [a Pyodide worker](studio/shell/engine.js) from local files. It handles Check, simulation and conversion offline. The native runner still needs Python and the EV3 driver for device checks, transfer, Stop and monitoring. A versioned handoff carries the compiled image and port requirements. No local web server is needed.

Each start checks the app manifest at `https://aacchhee.github.io/brickstudio/app-v1/manifest.json`, whatever becomes of the copy that runs. The project's HTTPS Pages deployment is the trusted publisher. Its maintainers can ship code that runs with the editor’s permissions. SHA-256 checks detect incomplete or inconsistent files. They cannot protect against a compromised publisher. The updater requires a newer source commit time, matching bridge and execution plan versions and the complete file list. It fetches changed files, verifies them and tries the full bundle at the next start.

The app can hold three copies. The installed copy came with the app. The active copy is a downloaded one that has proved itself. A new copy waits for its first start. The newest one opens. [updates.js](studio/shell/updates.js) chooses it and [engine.js](studio/shell/engine.js) runs it. An update cannot repair these two files, so keep their rules few.

Each start is noted before any code of the copy runs. The note goes away five seconds after the editor is ready, and not before the check for updates has ended. A copy that hangs earlier has not proved itself and cannot keep a corrected one out. Before retrying a copy that failed to start, the app first looks for a newer version. When it has used up its tries, the fallback opens and checks for updates in the background. It waits up to 10 seconds, and up to a minute after two such starts.

| What happens | New copy | Active copy | Installed copy |
| --- | --- | --- | --- |
| Good start | Becomes the active copy | The count ends | The count ends |
| Closed normally before startup finishes | Keeps its tries | Keeps its tries | Keeps its tries |
| Hangs, crashes or takes over 45 seconds | Left out after 2 starts in a row | Left out after 5 in a row | Always stays. After 5 in a row the lesson is put aside |
| Error | Tried once more without asking, then refused until its files change | The same | Tried once more. Then the lesson is put aside. Then a message with **Try again** |
| Another window is still starting | Waits. This window opens the active or installed copy | Opens and is not counted | Opens and is not counted |
| No room for the close receipt | Waits | Opens if the shorter note fits, otherwise waits | Opens |
| No room for the note | Waits | Opens. If that start does not end well, the installed copy is next. It is counted once there is room again | Opens |
| No store, or no answer in 6 seconds | Waits | Waits | Opens |
| Record damaged or unreadable | Removed or ignored. Later versions get in | Removed or ignored. Later versions get in | |
| Newer publication | Is replaced | Stays until the new copy has proved itself | Stays |
| Equal or older publication, or offline | Opens as before | Opens as before | Opens as before |
| Installed editor or compiler files changed | Not used any more | Not used any more | The new one opens |

If the window lock service fails or times out, the installed copy opens without counting this start. Older WebViews without the lock API count each start.

After repeated failures the app remembers the files of the last 20 failed copies. A new publication with those files stays out. A corrected copy can enter. A responsive window records an early close on pagehide. A forced shutdown without that signal looks like a crash.

Nothing in a stored lesson keeps the editor from opening. A program with an unknown block, field or choice, or damaged text, is put aside unchanged under a key of its own, `lesson-aside-1` and so on. The other programs open as before. A notice offers it as a file. Once a copy runs that can read it, the notice offers to open it again. **Open code** also takes such a file. Without room to put it aside, the lesson stays in its place and nothing replaces it. The app puts one lesson aside until a start succeeds. If the installed copy then fails again, the lesson is not the cause and the message appears.

Leave `localStorage` alone until the database has answered. A page on a local file that uses it earlier can get a storage that is not connected to the device, and then nothing it writes is kept.

A rollback does not touch saved programs. The editor, compiler and compatible EV3 library update together. A native interface change needs a new app build. A missing feed leaves offline editing available. The guide reader checks separately in an isolated frame. Uncached images and direct Ask AI calls require connectivity.

**Build guides → Offline guides** shows the size of the full set and how much is left to download. By default the reader loads pictures on demand. **Download all guides** reuses existing pictures and keeps an offline copy of the reader with them. Keep the app open during the download. Try again after an interruption to reuse completed files. A saved set stays available until a replacement finishes. The current step stays open when only pictures change. A new reader opens at its catalogue. The app checks for guide updates at startup, on reconnect and every six hours while open. An arrow on Build guides signals an available update. Select **Update guides** to download it. **Remove downloads** clears guide pictures and switches back to on-demand loading. Saved programs are separate. Clearing app data also removes offline guides. Before leaving Wi-Fi, reopen a guide offline to check storage on your device. External links, online videos and direct Ask AI requests still need a connection.

The library revision in the manifest identifies the source used by the website build. The worker checks this identity inside the compiler archive. Before accepting a changed compiler, both apps compile a tone and a drive with a touch sensor. The installed runner validates both plans without connecting to a brick. A changed plan format or meaning requires a new `PLAN_VERSION` in [execution.py](studio/execution.py). Change the bridge version for incompatible host calls. Keep the publisher’s library checkout, requirements and source links together. Publish from a new Studio commit so installed apps can order updates.

Install Quarto 1.9.35 for the shared [guide build](classroom/README.md). The [app workflow](.github/workflows/studio.yml) stages local Blockly assets and a small Python module allowlist. The desktop ZIP contains one PyInstaller executable. It unpacks its Python and pywebview components into a temporary folder at launch. Keep WebView2 and .NET Framework 4.8 or later installed. Android uses Chaquopy, Java 17, Gradle 8.11.1, SDK 35 and Python 3.11. Building requires downloading dependencies. The staged editor uses local files. Android declares the Internet permission for editor and guide updates, pictures and optional Ask AI requests and model lookup. Copy prompt works offline. The Bluetooth permission prompt appears when connecting on Android 12 or newer.

```powershell
git init .deps/ev3-models
git -C .deps/ev3-models fetch --depth 1 https://github.com/aacchhee/ev3-models.git 326c5b4c88be7e15a7635b849ea22416390cc9d3
git -C .deps/ev3-models checkout --detach FETCH_HEAD
python -m pip install -r requirements.txt -e ".[windows]"
npm.cmd --prefix studio ci --ignore-scripts
npm.cmd --prefix classroom ci --ignore-scripts
npm.cmd --prefix studio run build
npm.cmd --prefix studio test
python -m unittest discover -s tests
python -O -m unittest discover -s tests
python -m studio.windows
```

Run `gradle -p android testDebugUnitTest assembleDebug` with the Android build tools installed after staging. Do not run a connected Android test task on a classroom device. CI creates an isolated Android emulator and checks that it is virtual before launching the instrumented test. CI launches the Windows executable twice with `--offline-check` and a disposable WebView2 profile to check that the lesson survives a restart. Regenerate VS Code signatures after catalogue changes with `python -m studio.typegen`.

Review [conversion](studio/language.py), [simulation](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/ev3libs/machine.py), [compilation](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/ev3libs/compiler.py), [transport](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/ev3libs/transport.py), [Android host](android/src/main/java/org/pyrbf/studio/StudioActivity.java) and [Windows host](studio/windows.py). The Bluetooth adapter depends on pinned ev3_dc internals. Its offline tests use memory frames, including failed read-back and rejected motion. Real pairing, transfer, playback, device compatibility and assistive technology testing are still open.

## Packaging and Android signing

Use **Windows and Android apps** on the exact branch to test both packages without publishing. The Windows artifact contains the release ZIP. An ordinary manual run produces a release-mode APK signed with that runner’s temporary test certificate. Save work outside the app before changing builds. **Never distribute a test APK as the release.** Android uses `org.pyrbf.studio`, version code 4, up from 3 in v0.2.1.

Set up the permanent key once, outside the checkout on a trusted computer with a JDK and GitHub CLI. Use a private directory and a strong unique password. Keep encrypted offline backups of the keystore and password for future releases.

```sh
umask 077
keytool -genkeypair -keystore brickstudio.p12 -storetype PKCS12 -alias brickstudio -keyalg RSA -keysize 4096 -validity 12000
base64 < brickstudio.p12 | tr -d '\r\n' | gh secret set ANDROID_KEYSTORE_BASE64 --repo aacchhee/brickstudio
gh secret set ANDROID_KEYSTORE_PASSWORD --repo aacchhee/brickstudio
```

Enter the same password at the last hidden prompt. Never paste signing material into a workflow input, log or commit. A signed manual rehearsal uses `gh workflow run studio.yml --ref apps/next-release -f sign=true`. Check both downloads and complete the hardware checks before tagging. Tag the reviewed commit as `v1.0.0` and push just that tag. The tag workflow requires both secrets, rebuilds and tests the packages, then creates or updates the GitHub release with these two files and [release notes](RELEASE.md). Keep the same key and increase the version code for every subsequent Android release.

## Recording on the brick

The Windows and Android apps share the [recording controls](classroom/README.md#record-measurements)
with the browser. With **Record only**, the EV3 gives a short high beep and
lights up orange after the first valid reading. A longer low beep and green
light mean sampling has ended. The EV3 then writes the file. Choose **Refresh**
and wait for **Save CSV**. Interrupting with Stop or Back can leave an
incomplete file. **Run code and record** leaves sound and light choices to
the lesson. After a completed measurement, choose **Save CSV** and a
local destination. Saving a CSV leaves the open lesson and its filename alone.
