# Try a lesson on the virtual EV3

Open **Menu → Simulator** or choose **Simulator** on the virtual brick. You can leave the EV3 switched off. **Simulate** uses the lesson in the current Blocks or Python tab. **Editor** takes you back to the same program. Each example opens a lesson with its own setup. Save a scenario before replacing readings you want to keep.

## Will the robot stop at exactly 5 cm?

1. Choose **Readings & CSV → Try an example → Stop below 5 cm**.
2. Choose **Simulate**, pause, then step to the next change. At 1 second the sensor reads 5 cm. The test is still false and the wheels turn.
3. Step again. At 2 seconds the reading is 4 cm. The test becomes true and the program stops the motors.
4. Return to **Editor** and open **Python**. Change `<` to `<=` and simulate again. Now the test is true at 1 second.

Try the same experiment with a starting value of 4 cm. The robot can finish without moving. Keep all readings at or above 5 cm with the original test and the simulator will reach its time limit.

## Choose what the sensors see

| View | Try this | What changes the reading? |
| --- | --- | --- |
| **Fixed values** | Select a port, set Touch to pressed and run a lesson. | Your setting stays in place. |
| **Readings & CSV** | Drag a point across for time or up for value. Tap the graph to add a reading. | Each sensor keeps its last value until the next point on its timeline. |
| **Driving field** | Move the wall closer or start farther away. Repeat with half the speed. | The virtual motors turn the wheels. The program reads the sensors as the robot moves. |

The small step graph beside a fixed value takes you to its timeline. Add another sensor to give it its own changes on the same clock. Choose an existing point and use the time and value boxes for precise changes. The first point stays at zero. There is room for 128 points per editable series. Try the six sensor examples for distance, a black line, a press and release, ambient light, a turn and infrared proximity.

**My scenarios → Save here** keeps a named experiment on this device, including its settings and any selected recording. Open it again with another program. Save the lesson separately with **Save code**. Clearing site or app data can erase local scenarios. Remove recordings before sharing a device.

## Inspect a run

Pause, drag the time slider or step to the previous and next changes. Restart replays the same run. Choose **Simulate** after changing a lesson or setup. Playback speed changes how quickly you watch. The time limit controls how many simulated seconds the program can run, up to 60.

- Check the time beside a true or false test to see when it last changed. Look at the sensor reading, motor commands and named variables at that instant. For a two-part test, ① and ② show each side. A dash means the first side decided the result and the second was skipped.
- Switch back to **Editor** during replay to see blocks or Python lines highlighted where the simulator can identify them. More than one stack can be active. Operations at the same instant appear together.
- The result distinguishes completion, a program stopping motors and time running out. Any motors still running at the end are switched off by the simulator. That automatic stop does not add a stop command to your lesson.
- The log shows up to 500 events. Long runs can show a partial replay. Detailed output, field samples and program changes each have a separate 12,000-entry limit.

## Which end is the front?

Watch the yellow marks on the wheels. The triangle marks the front. The display shows shaft speed commands, encoder degrees and estimated wheel travel. One full turn of a 56 mm wheel travels about 17.6 cm on a surface with no slip. Resetting an encoder changes its zero without undoing the travel.

Start with the program's wheels setting. Try swapping left and right or flipping the front on the wheel display. Compare the **Simple SuGO** and **BOBB3E** lessons with their matching wheel setups. On BOBB3E the forks are the front, so the example uses negative motor speed. Changing the simulated mounting leaves the program and real wiring unchanged.

## Drive on a mat

Choose **Driving field**, then **Stop below 5 cm**. The straight track starts 60 cm from a wall. With the example settings the virtual robot stops after 2.26 seconds at speed 50 and 4.52 seconds at speed 25. In **Readings & CSV** the original 4 cm reading always arrives after 2 seconds, even at half speed.

Drag the robot, walls and coloured strips. You can also select an object and change the numbers or use the arrow keys on the field. Adjust the starting angle, or zoom in. Choose another layout and then the first one again to put everything back. Each run begins at the chosen starting position. **Follow the line** steers along the edge of a black strip using reflected light. **Turn left** shows a curve and the path travelled.

Open **Wheels and sensors** to set wheel size, spacing, front, ports and sensor offsets. Check the selected sensors against the lesson. The standard field uses touch on 1, gyro on 2, colour on 3 and ultrasonic on 4. A missing input uses the simulator default and shows a warning. A default zero can satisfy a distance test immediately.

## Share a field and change the robot

In **Driving field**, open **Share fields and robots · JSON**. Save **Field only** for the class. The start belongs to the mat. A robot profile stores the chosen geometry and virtual ports. A full setup includes both. Keep programs and recordings separately. A mat can be reused with a different robot if there is room around the starting point.

Choose the model in the simulator. **Bare brick** starts with no wheels or devices. Plug in a virtual motor and inspect its shaft angle without moving across the mat. Try the same sensor in **Fixed values**, **Readings & CSV** and **Driving field**. Missing devices are reported. Connecting a virtual motor never assigns real hardware.

BOBB3E drives forks first with B on the left, C on the right and negative forward commands. Its 12-tooth motor gear turns a 20-tooth gear. One motor rotation advances the ideal belt by about 57.6 mm. Its infrared reading is relative. The original Simple SuGO lesson assumes A left and D right. The original guide photographs can show opposite wiring. Verify the physical build.

## Set up grey patches

Default black and white are 8% and 78% reflected light. Add a strip, choose the colour and set **Reflection %** from 0 to 100. The colour ID stays the same. Choosing another colour restores the corresponding default. The last strip wins where strips overlap. For a different paper background, put a white strip across the mat before adding the line. Use measurements from the actual sensor at its mounted height if available.

A virtual sensor samples a point under its lens as the robot moves. To study a real transition or noisy readings use a CSV recording. For a line-following controller that steers off course, use a field so its new position affects the next reading.

The [JSXGraph extension](https://github.com/aacchhee/jsxgraph-quarto/blob/feature/robot-field/docs/robot-field.md) reads the same JSON in a Quarto or CTM exercise. The per-model [simulation dictionaries](https://github.com/aacchhee/ev3-models/blob/a9b7b7115a48dd0aaeb024c79f2eeedec81ddb64/SIMULATION.md) live beside the models. The build reads them once from the pinned catalogue. Choosing a model works offline. Changes to model geometry and wiring need a fresh review before the pin is updated.

## Replay a recording

1. Save a [Brick Studio recording](README.md#record-measurements) as CSV. You can disconnect the EV3 before opening it. For practice, use the [sample CSV](examples/approach.csv) with invented data.
2. Choose **Readings & CSV → Open CSV**. Inspect a channel and set its virtual port. Ultrasonic recordings use millimetres. Choose mm, cm or inches for display. Infrared proximity is a relative number from 0 to 100.
3. Choose **From** and **To** in seconds. Playback begins at the selected start. The selected span can cover up to 60 seconds. Set the simulator time limit separately. The last available reading holds after the interval.
4. Run the lesson and pause at a marker. Compare recorded motor angles relative to the start, measured speed, variables and markers with their simulated counterparts when those columns exist. A speed command and a measured speed can differ. Change the lesson and run again using the same recording.

The importer reads the recorder's numeric columns and `elapsed_ms` timestamps, keeping irregular intervals. A program sees a change the next time it checks the sensor. Missing or invalid cells are skipped. Playback needs a starting value for each enabled input. Disable an input that starts late to include earlier readings. An invalid structure or time order is rejected. Each CSV can be up to 6 MiB. The file stays local.

## What to check on a real robot

The [virtual device](../studio/preview.py) follows the shared execution clock. The [field](../studio/field.py) integrates two ideal wheel speeds on a 140 × 72 cm mat. The body is circular, the walls are rectangles and the wheels can still turn against a wall. A front bumper detects contact. A single forward ray estimates range. The edge of the mat acts as a wall, so the ultrasonic sensor sees it too. A robot that drives into a wall in a curve stops turning as well. With some robots, such as **Flipper Sumo Core** and the passive scoop, the sensor sits so far back that the body meets the wall before the reading drops below 5 cm. Try a larger distance there. Ambient light, RGB values, the remote and beacons are not simulated on the field yet. Colour comes from a point on the floor and reflection uses the selected surface percentage. Gyro angle is relative to the start. Infrared response and tracked wheel dimensions are estimates.

The guide models supply wiring profiles and some dimensions. The guide pictures show fixed construction views. JSXGraph draws the timelines and driving field. Its SVG renderer keeps the front, wheels, sensors and path visible while rotating and dragging offline. The simulator uses the editor's steering arrow. It does not load CAD files during a lesson.

Before treating the simulation as a prediction, measure each build under supervision. Start with the wheels raised to verify port order, shaft signs and front. On the floor, record straight travel per revolution, speed ramps, braking distance, turn radius and slip in both directions. Repeat at different battery levels and loads. Check ultrasonic offsets and angled targets, infrared response, light and colour thresholds on the actual tape, bumper travel, gyro drift and polling delays. Keep the CSV and compare repeat runs before adjusting the model.
