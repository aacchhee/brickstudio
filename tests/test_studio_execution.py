"""WebAssembly-to-device handoff with a simulated brick on each OS boundary."""
import base64
import json
import unittest
from unittest.mock import patch

from ev3libs.testing import ACTIVE, IDLE, RUNNING, PATH
from outcomes import Result
from studio.api import request_json, respond
from studio.mobile import AndroidBrick
from studio.windows import Bridge
from tests.test_studio_native import ENDED, status
from tests.test_studio_transport import MemoryChannel

PORTS = bytes([7, 0, 7, 0, 7, 0, 126, 0, 16, 0, 126, 0, 126, 0, 126, 0])
LESSONS = ("robot.drive_until(robot.pressed(1), 0, 25)", "robot.motor_until('A', robot.pressed(1), 25)")


def plan(source):
    raw = json.dumps(dict(method="compile", source=source, prepare=True))
    return json.loads(request_json(raw))["compiled"]


@patch("runner.time.sleep", lambda _: None)
class Handoff(unittest.TestCase):
    def test_update_probes_do_not_touch_the_brick(self):
        sound, drive = plan("robot.beep(523, 0.15)"), plan(LESSONS[0])
        request = dict(method="validatePlans", sound=sound, drive=drive)
        channel = MemoryChannel()
        bridge = Bridge()
        bridge._device = "00:11:22:33:44:55"
        with patch("studio.windows.open_bluetooth") as device:
            for call in (bridge.request, lambda raw: request_json(raw, channel)):
                self.assertEqual(json.loads(call(json.dumps(request))), {"execution": 1})
                for change in ({"version": True}, {"version": 2}, {"digest": ""}, {"mask": 1},
                               {"devices": {}}, {"pairs": []}):
                    result = call(json.dumps(dict(request, drive=drive | change)))
                    self.assertIn("error", json.loads(result))
            device.assert_not_called()
        self.assertFalse(channel.commands)

    def test_conditions_and_wire(self):
        for source in LESSONS:
            compiled = plan(source)
            image = base64.b64decode(compiled["image"])
            self.assertTrue(compiled["endless"])
            idle = IDLE + bytes(compiled["mask"].bit_count() + 1)
            for touch in (1, [[0, 0], [1, 1]], 0):
                preview = respond(dict(method="simulate", source=source, inputs={"touch1": touch}, seconds=3))
                self.assertEqual(preview["complete"], touch != 0)
                self.assertEqual([e[0] for e in preview["events"] if e[1] == "move"], [] if touch == 1 else [0])
                if isinstance(touch, list):
                    self.assertEqual(preview["seconds"], 1)
                for platform in ("windows", "android"):
                    for result in ("normal", "stop", "loss"):
                        with self.subTest(source=source, touch=touch, platform=platform, result=result):
                            self.run_on_brick(platform, result, touch, compiled, idle, image)

    def run_on_brick(self, platform, result, touch, compiled, idle, image):
        request = json.dumps(dict(method="play", runId=5, compiled=compiled))
        finished = [status(RUNNING, 0, Result.DONE, 1), ENDED, idle]
        replies = [] if touch == 1 else [status(RUNNING)]
        if result == "normal":
            if touch:
                replies.extend(finished)
        else:
            replies.extend([ACTIVE, b"", IDLE + bytes(5)])
        channel = MemoryChannel(PORTS, IDLE, idle, RUNNING, *replies)
        bridge = Bridge()
        bridge._device = "00:11:22:33:44:55"
        exchange = channel.exchange
        channel.stopRequested = lambda: bridge._interrupt == 5

        def monitor(frame):
            if frame[4] == 0 and sum(cmd[4] == 0 for cmd in channel.commands) == (4 if touch == 1 else 5):
                if result == "loss":
                    return b""
                if result == "stop":
                    bridge.request('{"method":"interrupt","runId":5}')
            return exchange(frame)

        channel.exchange = monitor
        # Request Stop immediately after the launch or the first live poll.
        if result == "stop":
            channel.direct = iter([PORTS, IDLE, idle, RUNNING] + replies[:-3] +
                                  [status(RUNNING), ACTIVE, b"", IDLE + bytes(5)])
        with patch("studio.api.compiled", side_effect=AssertionError("recompiled")), \
                patch("runner.ENDLESS_SECONDS", 0 if result == "normal" and not touch else 10), \
                patch("studio.windows.open_bluetooth") as device:
            device.return_value.__enter__.return_value = AndroidBrick(channel)
            answer = json.loads(request_json(request, channel) if platform == "android" else bridge.request(request))
        self.assertEqual(channel.file, image, answer)
        self.assertEqual(sum(f[4] == 0 and PATH.encode() in f for f in channel.commands), 1)
        if result == "normal":
            self.assertEqual(answer.get("running"), not touch, answer)
        elif result == "stop":
            self.assertEqual(answer, {"stopped": True})
        elif platform == "android":
            self.assertTrue(answer.get("transportError"), answer)
        else:
            self.assertEqual(answer, {"error": "interrupted"})
            self.assertIsNone(bridge._device)

    def test_invalid_or_unwired_never_starts(self):
        compiled = plan(LESSONS[0])
        for change in ({"version": 2}, {"mask": 16}, {"digest": ""}, {"tones": True}):
            with self.assertRaises(ValueError):
                respond(dict(method="play", compiled=compiled | change))
        channel = MemoryChannel(bytes([126, 0]) * 8)
        reply = json.loads(request_json(json.dumps(dict(method="play", compiled=compiled)), channel))
        self.assertEqual(reply["error"], "wiringMismatch")
        self.assertFalse(channel.file)
