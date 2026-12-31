"""Deterministic examples on the virtual mat. No claims about a physical EV3."""

import math
import unittest

from studio.api import respond
from studio.field import Field


def drive(field, seconds, left=50, right=50, wheels=("B", "C", 1)):
    field.advance(seconds, {"B": (left, None), "C": (right, None)}, wheels)


class FieldTests(unittest.TestCase):
    def test_wheel_revolution_and_direction(self):
        for diameter in (36, 56, 81.6):
            for sign in (-1, 1):
                f = Field({"diameter": diameter, "x": 480, "items": []})
                drive(f, .72, wheels=("B", "C", sign))
                self.assertAlmostEqual(f.x, 480 + sign * math.pi * diameter)
                self.assertEqual(f.y, 360)
        f = Field({"ports": "AD", "sign": -1, "x": 480})
        drive(f, 1)
        self.assertEqual(f.x, 480)
        f.advance(.72, {"A": (-50, None), "D": (-50, None)}, ("B", "C", 1))
        self.assertAlmostEqual(f.x, 480 + math.pi * 56)

    def test_mirrored_arcs_and_spin(self):
        for spacing in (102, 118, 144):
            a, b = Field({"spacing": spacing}), Field({"spacing": spacing})
            drive(a, .4, 20, 40)
            drive(b, .4, 40, 20)
            self.assertAlmostEqual(a.x, b.x)
            self.assertAlmostEqual(a.y, 720 - b.y)
            self.assertLess(a.y, 360)
            self.assertEqual(a.read("angle", 2), -b.read("angle", 2))
            self.assertEqual(a.read("gyro_rate", 2), -b.read("gyro_rate", 2))
            self.assertAlmostEqual(a.heading, -80 * math.pi * 56 / 360 / spacing)
        f = Field({"heading": 30, "spacing": 112})
        drive(f, .36, 50, -50)
        self.assertEqual(f.read("angle", 2), 90)
        self.assertEqual(f.snapshot()["heading"], 120)
        self.assertEqual((f.x, f.y), (220, 360))

    def test_wall_and_sensor_positions(self):
        self.assertEqual(Field({}).read("distance", 4), 600)
        self.assertEqual(Field({"rangeOffset": 20}).read("distance", 4), 660)
        self.assertEqual(Field({"heading": 90}).read("distance", 4), 280)
        self.assertEqual(Field({"heading": -90}).read("distance", 4), 280)
        self.assertEqual(Field({"heading": 180}).read("distance", 4), 140)
        self.assertEqual(Field({"y": 100}).read("distance", 4), 1100)
        self.assertEqual(Field({"heading": -45}).read("distance", 4), round(360 * math.sqrt(2) - 80))
        f = Field({"sensors": ["", "", "", "infrared"]})
        self.assertIsNone(f.read("distance", 4))
        self.assertIsNone(f.read("reflection", 3))
        self.assertIsNone(f.read("angle", 2))
        self.assertEqual(f.snapshot()["sensors"], {"proximity4": 86})
        drive(f, 2)
        self.assertLess(f.read("proximity", 4), 20)

    def test_bumper_contact_release_and_backing_against_boundary(self):
        f = Field({})
        drive(f, 5, 100, 100)
        self.assertAlmostEqual(f.x, 820, places=3)
        self.assertEqual(f.read("touch", 1), 1)
        self.assertEqual(f.read("distance", 4), 0)
        drive(f, .1, -20, -20)
        self.assertEqual(f.read("touch", 1), 0)
        drive(f, 5, -100, -100)
        self.assertAlmostEqual(f.x, 80, places=3)
        self.assertTrue(f.contact)
        self.assertEqual(f.read("touch", 1), 0)

    def test_color_on_strip_and_sensor_offsets(self):
        for x, color in ((484, 6), (485, 1), (535, 1), (536, 6)):
            self.assertEqual(Field({"x": x}).read("color", 3), color)
        self.assertEqual(Field({"x": 500, "colorOffset": 30}).read("color", 3), 6)
        config = dict(x=500, y=150, sensors=["color", "", "", "color"])
        self.assertEqual(Field(config).snapshot()["sensors"],
                         {"color1": 6, "reflection1": 78, "color4": 1, "reflection4": 8})
        self.assertEqual(Field(dict(config, sideOffset=40)).read("color", 1), 1)
        f = Field({"items": [{"type": "strip", "x": 280, "y": 360, "w": 30, "h": 30, "color": 5}]})
        self.assertEqual(f.read("color", 3), 5)

    def test_bad_geometry(self):
        wall = {"type": "wall", "x": 220, "y": 360, "w": 50, "h": 200}
        for config in ({"spacing": 0}, {"x": 30}, {"ports": "AA"}, {"sensors": []},
                       {"items": [wall]}, {"items": [wall] * 25}, {"items": [None]},
                       {"heading": float("nan")}, {"diameter": True}, {"sign": 0}):
            with self.subTest(config=config), self.assertRaises(ValueError):
                Field(config)

    def test_rate_changes_before_clock_tick(self):
        f = Field({})
        wheels = ("B", "C", 1)
        f.sync({"B": (50, None), "C": (-50, None)}, wheels)
        self.assertEqual(f.read("gyro_rate", 2), 233)
        self.assertEqual(f.read("angle", 2), 0)
        f.sync({}, wheels)
        self.assertEqual(f.read("gyro_rate", 2), 0)


def run_on_mat(source, **config):
    return respond(dict(method="simulate", source=source, trace=True, field=config, seconds=8))


class FieldLessons(unittest.TestCase):
    def test_speed_changes_arrival_time(self):
        for speed, at in ((50, 2.26), (25, 4.52)):
            source = f"robot.drive_until(robot.distance(4, 'cm') < 5, 0, {speed})"
            result = run_on_mat(source)
            self.assertEqual(result, run_on_mat(source))
            self.assertTrue(result["programStop"])
            self.assertEqual(result["seconds"], at)
            self.assertGreaterEqual(result["field"][-2][1]["sensors"]["distance4"], 50)
            self.assertLess(result["field"][-1][1]["sensors"]["distance4"], 50)

    def test_program_sign_and_mounted_sign(self):
        source = "robot.wheels('B', 'C', 'turned')\nrobot.drive(0, 1, 'rotations', 50)"
        for config, sign in (({}, 1), (dict(ports="BC", sign=1), -1), (dict(ports="BC", sign=-1), 1)):
            r = run_on_mat(source, x=500, **config)
            self.assertEqual(r["angles"]["B"], -360)
            self.assertAlmostEqual(r["field"][-1][1]["x"], 500 + sign * 56 * math.pi, places=3)

    def test_line_crossing_touch_and_gyro(self):
        for condition, speed, turn, at in (("robot.color_is(3, 'black')", 25, 0, 2.18),
                                           ("robot.pressed(1)", 70, 0, 1.76),
                                           ("robot.angle(2) > 45", 40, 100, .26)):
            result = run_on_mat(f"robot.drive_until({condition}, {turn}, {speed})")
            self.assertTrue(result["programStop"])
            self.assertEqual(result["seconds"], at)

    def test_follow_edge(self):
        source = """for i in range(300):
    if robot.reflection(3) < 25:
        robot.start_tank(20, 35)
    else:
        robot.start_tank(35, 20)
    robot.wait(0.02)
robot.stop_moving()"""
        result = run_on_mat(source, y=353, items=[dict(type="strip", x=700, y=385, w=1200, h=50, color=1)])
        self.assertTrue(result["complete"])
        self.assertEqual({s["sensors"]["color3"] for t, s in result["field"]}, {1, 6})
        self.assertGreater(result["field"][-1][1]["x"], 1000)
        self.assertTrue(all(abs(s["y"] - 360) < 1 for t, s in result["field"] if t > 2))
