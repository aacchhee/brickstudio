# Offline test suites

- [EV3 Library](https://github.com/aacchhee/ev3-libs/tree/6da89e76705711dd95ef8835b51f799e95d5a9bc/tests) checks
  commands, device protocols, the inspector, logic, loop limits, motion,
  programs, readings, rehearsal, robot behavior, runtime and upload.
- [EV3 Models](https://github.com/aacchhee/ev3-models/tree/main/tests) checks
  axes, bench fixtures, builders, catalogue direction and bytecode, community
  models, device profiles, EV3Lessons, examples, FLLCasts, navigation,
  methods, profiles, result handling, Robotsquare, motion safety and waits.
  Its guide tests check the catalogue, the local guide reader, step pictures
  and translations. Every redrawn robot has tests of its own for wiring,
  steps and battery changes. The LDraw check verifies CAD part references in robot folders on main and development.
- [Brick Studio](tests) checks lessons, file exchange, indentation, text
  preservation, bytecode from blocks, diagnostics, Python, previews, practice
  and transport. Browser tests cover the editor, guide reader, custom blocks, piano preview timing,
  the panel for direction and speed,
  step reviews, AI feedback and the full offline website. Android runs channel tests and
  exercises embedded Python, WebView, file intents, pairing failures and Stop
  in an isolated API 35 emulator. It checks that Connect, port reads, Run
  and Stop reuse a verified socket, a dropped first Run is never retried,
  and switching, disconnecting and closing release the socket. One lesson must survive an
  update from a build with a lower version. The other tests then run in the release build,
  signed with a disposable test key. Signed builds must carry the permanent certificate.
  Windows marks the ZIP and its single executable as Internet downloads and runs
  the extracted app as a fresh standard user in a path with spaces and Norwegian
  letters. A second launch checks that the saved Python lesson reopens.
  Both packaged editors drive once on the field of the simulator, and Back on Android closes the
  scenarios and the simulator before the app. The packaged WebView2 check exercises local files,
  simulation, guides, port mismatch and Stop. Missing WebView2 is simulated.
  Windows tests cover the paired brick list, identical names, keyboard entry,
  a fragmented first Run over one connection, a stale probe and recovery
  without automatically repeating a Run.
- [Reports](report) checks the service that turns a report from a guide into a GitHub
  issue, and the form in the guide with every version of every robot, against a
  stand-in for GitHub.
- After staging, install Playwright Chromium as in [README](README.md) and run
  `node studio/test-apps.cjs`. This tests the native editor at phone and tablet sizes and
  emulated Windows display scales of 100%, 150% and 200%, with each of the four languages
  on at least one of them. It uses the bundled WebAssembly compiler with simulated device and picker replies, including
  interrupted runs. Guide checks simulate a new published reader, offline fallback,
  missing and retried pictures, explicit source links, language changes, step
  retention and Stop from inside the reader. No physical robot, live AI provider or real user files are needed.

Run `node studio/test-guide-download.cjs` to save guide pictures for offline use in the
packaged reader, with the covers and one robot. It checks reuse of viewed pictures, offline
restart, reconnect, a changed image at the same URL, cancellation, corrupt
downloads and removal without losing a lesson. The fixture serves local files.

Run `npm --prefix studio run test:editor` for the editor and `node studio/test-guides.cjs` for the building guides.
Four guide checks run side by side. Add `--third` for a third of the guides, or part of a name such as `catalogue` for one check.

Run `node studio/test-values.cjs`, part of `test:editor`, for number, name and text entry, pointer drops near either edge of true and false, the connected and offline symbol key, and Android keyboard composition in Python.
The [app workflow](.github/workflows/studio.yml) builds both apps and runs the checks that belong to them:
the Windows program itself, the editor tests, updates, the rules for a start, offline guides, the editor with a
simulated brick, and the Android app in an emulator. The guides and the rest of `studio/test-starts.cjs` run in the website workflow.

Run `node studio/test-starts.cjs` for startup recovery and saved lessons.
Run `node studio/test-updates.cjs` for offline launches, downgrade refusal, incremental
updates and rollback on both host adapters. It changes the simulator inside the
compiler archive, checks its output offline and rejects a mismatched archive,
a broken compiler and a drive plan with the wrong motor mask. The separate cases in
`studio/test-starts.cjs` follow the table in [STUDIO.md](STUDIO.md#building-and-reviewing):
which copy opens after good, slow, hanging, failing and early closed starts, with two
windows, without room or a store and with damaged records, and what becomes of a
lesson that a copy cannot read. Run one part alone with
`node studio/test-starts.cjs rules`, `lessons` or `starts`, and add words from the
names of its cases to choose among the last two. Both packaged
WebViews check sound and drive plans through the installed runner without
connecting to a brick. The installed WebView checks also exercise the
piano, direction and speed, menus and example lessons at larger text sizes.

Shared simulator and wire fixtures live in
[ev3libs.testing](https://github.com/aacchhee/ev3-libs/blob/6da89e76705711dd95ef8835b51f799e95d5a9bc/ev3libs/testing.py).
A push runs the Python tests and `node classroom/test-quick.cjs`. It checks that the
editor starts and simulates, and that every guide opens and pages through with its words
and pictures. `node classroom/test-recording.cjs` follows a link from a course page to a finished
recording on a simulated EV3. **Run workflow** in [the website workflow](.github/workflows/classroom.yml)
starts the medium or the large tests, which also run on some nights. See [AGENTS.md](AGENTS.md#checks-and-publishing).
`test-apps.cjs`, `test-values.cjs` and `test-guide-download.cjs` take `--all` for every language, screen or picture. The library
workflow also compares rebuilt sample programs with the checked-in bytecode.

## Python test file locations

The names below omit the `test_` prefix and `.py` suffix.

| Suite | Files |
| --- | --- |
| EV3 Library | `commands`, `devices`, `inspect`, `logic`, `loop_limits`, `motion`, `programs`, `readings`, `rehearse`, `robot`, `runtime`, `upload` |
| EV3 Models | `assembly_plan`, `axes`, `bench_plan`, `builders`, `catalog_direction`, `catalogue_images`, `checked_motors`, `classroom_guides`, `community`, `compact_bot`, `cor3`, `device_profiles`, `discovery_build`, `droidbot_2`, `droidbot_jr`, `education`, `egg_decorator_core`, `endeavour`, `enterprise_build`, `enterprise_wiring`, `ev3lessons`, `ev3ram_candy_machine`, `ev3ram_clock_2`, `examples`, `flipper_wiring`, `fllcasts`, `guidance`, `methods`, `models`, `passive_scoop`, `profiles`, `public_chapters`, `puppy`, `quadcopter`, `raised_load_cart`, `review`, `robotsquare`, `routine_joints`, `seesaw_cables`, `stack_audit`, `standard_sugo`, `step_plan`, `studio_waits`, `track3r`, `track3r_wiring`, `triple_torque`, `upright_rover_core`, `variant_steps`, `vehicle_sections`, `wiring`, `wytch3` |
| Brick Studio | `capture`, `classroom_guides`, `lesson_edits`, `studio`, `studio_exchange`, `studio_execution`, `studio_indent`, `studio_keep`, `studio_names`, `studio_native`, `studio_notes`, `studio_problems`, `studio_python`, `studio_review`, `studio_transport`, `studio_values`, `windows` |

The model-specific device cases are in `device_profiles`. The catalogue
image check moved from `loop_limits` to `catalogue_images`. Guide inventory
and publishing cases are in EV3 Models. Classroom rehearsal and transport
cases are in Brick Studio.
