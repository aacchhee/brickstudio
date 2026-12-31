"""Run the editor's virtual device with the shipped library, never a real brick."""
import json
import unittest
from unittest.mock import patch

from ev3libs.machine import Simulator

from studio.api import request_json, respond


class OfflineOnly:
    def __getattr__(self, name):
        raise AssertionError("Simulation requested hardware: " + name)


def run(source, seconds=3, **inputs):
    return respond(dict(method="simulate", source=source, trace=True, inputs=inputs, seconds=seconds), OfflineOnly())


class PreviewTests(unittest.TestCase):
    def test_decisions(self):
        source = "robot.drive_until(robot.distance(4, 'cm') < 5, 0, 50)"
        readings = [[0, 180], [1, 50], [2, 40]]
        for op, at in [("<", 2), ("<=", 1)]:
            result = run(source.replace("<", op), distance4=readings)
            self.assertEqual(result["seconds"], at)
            self.assertTrue(result["programStop"])
            self.assertEqual(result["cleanup"], [])
            self.assertEqual(result["angles"]["B"], 500 * at)
            self.assertEqual([(t, test) for t, k, _, test, *_ in result["changes"] if k == "test"],
                             [(0, False), (at, True)])
        initial = run(source, distance4=40)
        self.assertEqual(initial["seconds"], 0)
        self.assertFalse(any(e[1] == "move" for e in initial["events"]))
        limit = run(source, distance4=readings[:2])
        self.assertFalse(limit["complete"])
        self.assertFalse(limit["programStop"])
        self.assertEqual(limit["cleanup"], ["B", "C"])
        self.assertEqual([e[1] for e in limit["events"]], ["move"])
        self.assertEqual(run("robot.start_tank(10, 10)")["cleanup"], ["B", "C"])

    def test_light_and_infrared(self):
        source = "robot.drive_until(robot.reflection(1) < 25, 0, 30)"
        for low, at in [(18, .84), (27, 3)]:
            result = run(source, reflection1=[[0, 70], [.6, 62], [.84, low], [.96, 72]])
            self.assertEqual(result["seconds"], at)
        source = "robot.drive_until(robot.proximity(4) < 20 or robot.timer() > 2, 0, 30)"
        self.assertEqual(run(source, proximity4=[[0, 70], [.8, 20], [1.1, 12]])["seconds"], 1.1)
        self.assertEqual(run(source, proximity4=70)["seconds"], 2.02)

    def test_temperature(self):
        source = "while robot.temperature(1) < 25:\n    robot.wait(0.1)"
        self.assertEqual(run(source, temperature1=[[0, 20.5], [1, 25.5]])["seconds"], 1)
        result = run("x = robot.temperature(1)")
        self.assertEqual(result["variables"]["x"], 20)
        bare = {"model": "bare", "sensors": ["", "", "", ""]}
        result = respond(dict(method="simulate", source="x = robot.temperature(1)", trace=True,
                              inputs={"temperature1": 21.5}, bare=bare), OfflineOnly())
        self.assertEqual((result["variables"]["x"], result["missing"]), (21.5, []))

    def test_short_circuit_and_completed_motion(self):
        source = "robot.drive_until(robot.proximity(4) < 20 or robot.timer() > 2, 0, -15)"
        near = run(source, proximity4=[[0, 70], [1.1, 12]])
        late = run(source, proximity4=70)
        for result, parts in [(near, [True, None]), (late, [False, True])]:
            tests = [row[-1] for row in result["changes"] if row[1] == "test"]
            self.assertEqual(tests, [[False, False], parts])
        skipped = run("if robot.pressed(1) and robot.pressed(2):\n    robot.wait(1)")
        self.assertNotIn("touch2", skipped["observed"])
        self.assertFalse(run("robot.drive(0, 1, 'seconds', 20)")["programStop"])
        self.assertTrue(run("robot.start_tank(30, 30)\nrobot.wait(.1)\nrobot.stop_moving()")["programStop"])

    def test_loops_show_both_sides_of_a_test(self):
        source = "while robot.distance(4) > 5 and not robot.pressed(1):\n    robot.wait(0.1)"
        far = run(source, distance4=[[0, 180], [1, 40]])
        pressed = run(source, distance4=180, touch1=[[0, 0], [1, 1]])
        for result, parts in [(far, [False, None]), (pressed, [True, False])]:
            tests = [row for row in result["changes"] if row[1] == "test"]
            self.assertEqual([row[-1] for row in tests], [[True, True], parts])
            self.assertEqual({row[4] for row in tests}, {"until"})
        wait = run("robot.wait_until(robot.pressed(1) or robot.timer() > 1)")
        self.assertEqual([row[-1] for row in wait["changes"] if row[1] == "test"], [[False, False], [False, True]])

    def test_random_numbers_vary(self):
        source = "x = random.randint(1, 1000000)"
        self.assertGreater(len({run("import random\n" + source)["variables"]["x"] for _ in range(5)}), 1)

    def test_long_calculation_keeps_the_drive(self):
        result = run("x = 0\nfor i in range(9000):\n    x += 1\nrobot.drive(0, 1, 'seconds', 30)\nx = 5")
        self.assertFalse(result["truncated"])
        self.assertEqual([row[0] for row in result["changes"] if row[1:3] == ["variable", "x"]], [0, 1])

    def test_wheels_and_stacks(self):
        source = """with robot.start():
    robot.wheels('A','D','turned')
    robot.drive_until(robot.pressed(1), 0, 40)
with robot.start():
    robot.wait(.2)
    robot.wheels('B','C')
    robot.reset_degrees('D')
    robot.wait(.1)
    a = robot.degrees('D')
    b = robot.reflection(3)
    robot.drive(0, .1, 'seconds', 30)"""
        inputs = dict(touch1=[[0, 0], [.5, 1]], reflection3=[[0, 25], [.3, 80]])
        result = run(source, **inputs)
        self.assertEqual(result, run(source, **inputs))
        self.assertEqual(result["angles"], dict(A=-200, B=30, C=30, D=-200))
        self.assertEqual(result["variables"], dict(a=-40, b=80))
        self.assertEqual([e for e in result["changes"] if e[1] in ("wheels", "zero")],
                         [[0, "wheels", "AD", -1], [.2, "wheels", "BC", 1], [.2, "zero", "D", -80]])

    def test_recording_size_and_time_validation(self):
        req = dict(method="simulate", trace=True, source="robot.wait(1)\na = robot.distance(4, 'mm')",
                   inputs={"distance4": [[i / 1000, i % 2000] for i in range(12000)]})
        raw = json.dumps(req)
        self.assertGreater(len(raw), 120000)
        self.assertEqual(json.loads(request_json(raw))["variables"], dict(a=1000))
        self.assertEqual(json.loads(request_json(raw.replace("simulate", "compile"))), {"error": "tooLarge"})
        for bad in [[], [[1, 3]], [[0, 1], [0, 2]], [[0, 1], [2, 1], [1, 4]]]:
            with self.assertRaises(ValueError):
                run("robot.wait(1)", distance4=bad)

    def test_sub_tick_time_limit(self):
        advance = Simulator.advance

        def bounded(device, seconds):
            self.assertGreater(seconds, 1e-8)
            advance(device, seconds)

        with patch.object(Simulator, "advance", bounded):
            for trace in (False, True):
                result = respond(dict(method="simulate", source="robot.wait(1)", trace=trace,
                                      seconds=.010000001), OfflineOnly())
                self.assertEqual(result["seconds"], .01)
                self.assertFalse(result["complete"])

    def test_cancelled_stack_leaves_replay(self):
        result = run("""with robot.start():
    robot.wait(2)
with robot.start():
    robot.wait(.1)
    robot.stop_others()
    robot.wait(.2)""")
        self.assertIn([.1, "at", 1, None, None], result["changes"])
        self.assertEqual(result["seconds"], .3)

    def test_sensor_frames_at_motor_changes(self):
        result = respond(dict(method="simulate", field={}, source="""robot.start_tank(30, -30)
a = robot.gyro_rate(2)
robot.wait(.04)
robot.stop_moving()
b = robot.gyro_rate(2)
robot.wait(.04)
c = robot.distance(3, 'mm')"""), OfflineOnly())
        frames = dict(result["field"])
        self.assertEqual(result["variables"], dict(a=140, b=0, c=0))
        self.assertEqual(frames[0]["sensors"]["gyro_rate2"], 140)
        self.assertEqual(frames[.04]["sensors"]["gyro_rate2"], 0)
        self.assertEqual(result["missing"], ["distance3"])
