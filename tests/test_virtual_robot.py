"""Robot profile and stationary brick regressions."""
import math
import unittest

from studio.api import respond
from studio.field import Field
from studio.preview import Preview


class VirtualRobotTests(unittest.TestCase):
    def test_bare_brick_has_no_drive_or_implicit_devices(self):
        source = "robot.drive(0, 1, 'seconds', 50)"
        for ports in ([], ["C"], ["B", "C"]):
            field = dict(model="bare", motors=ports, sensors=[""] * 4)
            r = respond(dict(method="simulate", trace=True, field=field, source=source))
            self.assertEqual(r["field"][-1][1]["x"], 220)
            self.assertEqual(r["field"][-1][1]["heading"], 0)
            self.assertEqual(r.get("missingMotors", []), sorted(set("BC") - set(ports)))
            for motor in "BC":
                self.assertEqual(r["angles"][motor], 500 if motor in ports else 0)
        for bad in (["A", "A"], ["Z"], "BC"):
            with self.assertRaises(ValueError):
                Preview({}, None, {"motors": bad})

    def test_bare_disconnected_stop(self):
        self.assertEqual(Field({"model": "bare"}).sensors, [""] * 4)
        r = respond(dict(method="simulate", trace=True, bare={"motors": ["B"]},
                         source="robot.stop_moving()"))
        self.assertEqual(r["missingMotors"], ["C"])
        with self.assertRaises(ValueError):
            Preview({}, None, [])

    def test_bare_sensor_only_reads_its_attached_type(self):
        for kind in ("", "touch", "ultrasonic"):
            r = respond(dict(method="simulate", trace=True, inputs={"distance4": [[0,200]]},
                             bare={"sensors": ["", "", "", kind], "motors": []},
                             source="x = robot.distance(4, 'cm')"))
            self.assertEqual(r["variables"]["x"], 20 if kind == "ultrasonic" else 0)
            self.assertEqual(r["missing"], [] if kind == "ultrasonic" else ["distance4"])

    def test_track_reduction_keeps_encoder_and_changes_travel(self):
        r = respond(dict(method="simulate", source="robot.drive(0, 1, 'rotations', -50)",
                         field=dict(ports="BC", sign=-1, diameter=30.56, spacing=128, driveRatio=.6)))
        self.assertEqual(r["angles"]["C"], -360)
        self.assertAlmostEqual(r["field"][-1][1]["x"], 220 + math.pi * 30.56 * .6, places=3)
        for ratio in (-1, False, 1e6):
            with self.assertRaises(ValueError):
                Field(dict(driveRatio=ratio))

    def test_measured_reflection_is_independent_of_colour_id(self):
        patch = dict(type="strip", x=280, y=360, w=40, h=20, color=1)
        for level in (0, 45, 100):
            f = Field({"items": [dict(patch, reflection=level)]})
            self.assertEqual(f.read("reflection", 3), level)
            self.assertEqual(f.read("color", 3), 1)
        for bad in (-1, True, 100.5):
            with self.assertRaises(ValueError):
                Field({"items": [dict(patch, reflection=bad)]})

    def test_colour_order_uses_mounting_and_separation(self):
        config = dict(sensors=["color", "", "color", "ultrasonic"], colorOrder=[3, 1],
                      colorSpacing=112, colorOffset=64, items=[
                          dict(type="strip", x=284, y=304, w=20, h=20, color=1)])
        f = Field(config)
        self.assertEqual(f.read("color", 3), 1)
        self.assertEqual(f.read("color", 1), 6)
        for order in ([3], [1, 1], [True, 3], [1, 4]):
            with self.assertRaises(ValueError):
                Field(dict(config, colorOrder=order))
