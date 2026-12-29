# Offline test suites

- [EV3 Library](https://github.com/aacchhee/ev3-libs/tree/main/tests) checks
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
  and transport. Browser tests cover the editor, guide reader, custom blocks, the piano,
  the panel for direction and speed,
  step reviews, AI feedback and the full offline website. Android runs unit and
  emulator tests. Windows opens the packaged app and compiles the chime.
- [Reports](report) checks the service that turns a report from a guide into a GitHub
  issue, against a stand-in for GitHub.

Shared simulator and wire fixtures live in
[ev3libs.testing](https://github.com/aacchhee/ev3-libs/blob/main/ev3libs/testing.py).
The workflows run Python suites in normal and optimized mode. The library
workflow also compares rebuilt sample programs with the checked-in bytecode.

## Python test file locations

The names below omit the `test_` prefix and `.py` suffix.

| Suite | Files |
| --- | --- |
| EV3 Library | `commands`, `devices`, `inspect`, `logic`, `loop_limits`, `motion`, `programs`, `readings`, `rehearse`, `robot`, `runtime`, `upload` |
| EV3 Models | `assembly_plan`, `axes`, `bench_plan`, `builders`, `catalog_direction`, `catalogue_images`, `checked_motors`, `classroom_guides`, `community`, `compact_bot`, `cor3`, `device_profiles`, `discovery_build`, `droidbot_2`, `droidbot_jr`, `education`, `endeavour`, `enterprise_build`, `enterprise_wiring`, `ev3lessons`, `examples`, `flipper_wiring`, `fllcasts`, `guidance`, `methods`, `models`, `passive_scoop`, `profiles`, `puppy`, `quadcopter`, `raised_load_cart`, `review`, `robotsquare`, `routine_joints`, `stack_audit`, `standard_sugo`, `step_plan`, `studio_waits`, `track3r`, `track3r_wiring`, `triple_torque`, `upright_rover_core`, `variant_steps`, `vehicle_sections`, `wiring`, `wytch3` |
| Brick Studio | `classroom_guides`, `studio`, `studio_exchange`, `studio_indent`, `studio_keep`, `studio_native`, `studio_notes`, `studio_problems`, `studio_python`, `studio_review`, `studio_transport` |

The model-specific device cases are in `device_profiles`. The catalogue
image check moved from `loop_limits` to `catalogue_images`. Guide inventory
and publishing cases are in EV3 Models. Classroom rehearsal and transport
cases are in Brick Studio.
