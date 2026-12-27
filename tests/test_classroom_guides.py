"""The classroom simulates and compiles without a connection."""

import json
import unittest
from unittest.mock import patch

from runner import Unconfirmed
from studio import from_python
from studio.api import CHIME, Lesson, request_json, respond
from studio.practice import SimulatedBrick


class Practice(unittest.TestCase):
    @patch("ev3_lib.transport.ev.EV3", side_effect=AssertionError("unexpected Bluetooth"))
    def test_practice_reads_back_and_traces_the_same_bytes(self, _):
        lesson = Lesson(CHIME)
        rehearsal = respond(dict(method="practice", program=CHIME))
        self.assertEqual(rehearsal["events"], lesson.simulate()["events"])
        self.assertEqual(rehearsal["size"], len(lesson.compile()))
        with patch.object(SimulatedBrick, "read_file", return_value=b"wrong"):
            with self.assertRaisesRegex(OSError, "read-back mismatch"):
                respond(dict(method="practice", program=CHIME))
        for method in ("practice", "play"):
            result = request_json(json.dumps(dict(method=method, source="robot.move('forward',1,'seconds')")))
            self.assertIn("error", json.loads(result))

    @patch("ev3_lib.transport.read_ports", return_value={"B": 7})
    def test_matching_program_may_run_on_the_robot(self, scan):
        moving = dict(source='robot.motor("B", "clockwise", 1, "seconds")\nrobot.beep(523, 0.1)')
        with patch("robot.run_lesson") as run:
            respond(dict(method="play", **moving), object())
        image, ports, steps = run.call_args.args[1:4]
        self.assertEqual((image, ports, steps), (Lesson(from_python(moving["source"])).compile(), (2,), 2))
        with patch("runner._check_timeout"), patch("runner.wait_idle"), patch("transfer.transfer") as send:
            respond(dict(method="upload", **moving), object())
        self.assertEqual(send.call_args.args[2], image)
        with self.assertRaisesRegex(ValueError, "onlySound"):
            respond(dict(method="direct", **moving), object())
        with patch("robot.run_lesson", side_effect=Unconfirmed):
            self.assertEqual(respond(dict(method="play", **moving), object())["running"], "stopped")
        with patch("robot.run_lesson", side_effect=RuntimeError("step 1: No motor on B")):
            with self.assertRaisesRegex(RuntimeError, r"No motor on B \(Motor B at 75% for 1 s\)"):
                respond(dict(method="play", **moving), object())
