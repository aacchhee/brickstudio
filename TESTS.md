# Offline test suites

- [EV3 Library](https://github.com/aacchhee/ev3-libs/tree/f454691d534aaa0c51e1ce5597bdfd8223f29c68/tests) checks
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
  and switching, disconnecting and closing release the socket. The upgrade check verifies rejection of
  the v0.2.1 certificate and saves a lesson across a same-signer update with
  a disposable test key. Signed builds download the uploaded APK, compare
  every byte and verify its signature. While the earlier preview is available,
  a signed rehearsal also installs the unmodified download over that preview
  on the emulator and checks that Nearby devices permission survives.
  Windows marks the ZIP and its single executable as Internet downloads and runs
  the extracted app as a fresh standard user in a path with spaces and Norwegian
  letters. A second launch checks that the saved Python lesson reopens. The packaged WebView2 check exercises local files,
  simulation, guides, port mismatch and Stop. Missing WebView2 is simulated.
  Windows tests cover the paired brick list, identical names, keyboard entry,
  a fragmented first Run over one connection, a stale probe and recovery
  without automatically repeating a Run.
- [Reports](report) checks the service that turns a report from a guide into a GitHub
  issue, and the form in the guide with every version of every robot, against a
  stand-in for GitHub.
- After staging, install Playwright Chromium as in [README](README.md) and run
  `node studio/test-apps.cjs`. This tests the native editor in four languages at
  phone and tablet sizes and emulated Windows display scales of 100%, 150% and
  200%. It uses the bundled WebAssembly compiler with simulated device and picker replies, including
  interrupted runs. Guide checks simulate a new published reader, offline fallback,
  missing and retried pictures, explicit source links, language changes, step
  retention and Stop from inside the reader. No physical robot, live AI provider or real user files are needed.

## Choose browser coverage

After building Studio and the website, use the following commands from the repository root.

| Command | Coverage |
| --- | --- |
| `npm --prefix studio test` | Short editor and simulator tests. Requires only the Studio build. |
| `npm --prefix studio run test:site` | Routine website checks, including the short editor tests, browser compilation, simulated EV3 ports and CSV, offline reload and report service. |
| `npm --prefix studio run test:full` | Complete editor and guide suites, startup and update recovery, full classroom browser tests and report form. |

The short editor tests check the toolbar at desktop, tablet and phone widths, compile and simulate a program, walk a Discovery guide in all four languages and exercise the simulator. The full editor and catalogue walks run in parallel on the same build. Use `npm --prefix studio run test:editor` or `npm --prefix studio run test:guides` to repeat one of them. Keep the staged files unchanged while testing.

Pushes and pull requests run the short checks. Use **Actions → Brick Studio website and Python tests → Run workflow** on the branch to request the full suite without publishing. The website workflow checks out the model records and prepared pictures without the CAD tree. Main runs the short browser checks before publishing. The dedicated Windows and Android release workflow retains its platform tests.

A branch push skips its checks only when the classroom workflow has a queued, running or successful pull request run for the same repository, head branch and commit. If a merge conflict prevents that run or the lookup fails, the push runs the routine checks.

Run `node studio/test-guide-download.cjs` to exercise the complete staged illustration
set through the packaged reader. It checks reuse of viewed pictures, offline
restart, reconnect, a changed image at the same URL, cancellation, corrupt
downloads and removal without losing a lesson. The fixture serves local files.

Run `node studio/test-values.cjs` for number, name and text entry, pointer drops near either edge of true and false, the connected and offline symbol key, and Android keyboard composition in Python.
The manual app workflow downloads both distributions, extracts the installed editor with `tools/check-packages.py` and runs `studio/test-delivery.cjs` in Chromium with a simulated OS bridge. It checks offline reopen and a hanging update. A signed build from main also checks the public feed with the earlier signed preview while that download is available.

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
[ev3libs.testing](https://github.com/aacchhee/ev3-libs/blob/f454691d534aaa0c51e1ce5597bdfd8223f29c68/ev3libs/testing.py).
The workflows run Python suites in normal and optimized mode. The library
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
