"""Deterministic examples on the virtual mat. No claims about a physical EV3."""

import math
import unittest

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
