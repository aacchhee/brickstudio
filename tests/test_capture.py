"""Recording uses the same editor and cable checks, never the ordinary image cache."""

import struct
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch, MagicMock

from ev3libs.testing import IDLE, fake_brick
from studio.api import respond
from studio.windows import Bridge

CONFIG = dict(seconds=600, period=50, channels={"B": "both", "4": "distance"})
PORTS = bytes([126, 0, 7, 0, 126, 0, 126, 0, 126, 0, 126, 0, 126, 0, 30, 0])


class CaptureTests(TestCase):
    def test_offline_compile_and_no_stale_settings(self):
        request = dict(method="compile", source="robot.wait(12)")
        original = respond(request)
        with_data = respond(dict(request, capture=CONFIG))
        self.assertEqual(with_data["mask"], 0)
        self.assertEqual(with_data["maxRows"], 12000)
        self.assertGreater(with_data["size"], original["size"])
        self.assertEqual(respond(request), original)
        self.assertNotIn("recording", original)

    def test_mismatch_before_upload(self):
        fs = fake_brick(bytes(16))
        reply = respond(dict(method="play", source="robot.wait(12)", capture=CONFIG), fs)
        self.assertEqual(reply["error"], "wiringMismatch")
        self.assertIn(reply["mismatch"]["port"], CONFIG["channels"])
        fs.write_file.assert_not_called()

    def test_will_not_start_over_active_or_full_slot(self):
        for replies, message in [([b"\x10"], "active"), ([IDLE, struct.pack("<ii", 6000, 500)], "captureSpace")]:
            fs = fake_brick(PORTS, *replies)
            with self.assertRaisesRegex((RuntimeError, ValueError), message):
                respond(dict(method="play", source="robot.wait(12)", capture=CONFIG), fs)
            fs.write_file.assert_not_called()

    def test_windows_save_csv_separate_from_lesson(self):
        with TemporaryDirectory() as folder, patch.dict("sys.modules", webview=MagicMock()):
            api = Bridge()
            api._window = MagicMock()
            target = Path(folder) / "measure.csv"
            api._window.create_file_dialog.return_value = str(target)
            data = "elapsed_ms,B_deg\n" + "".join(f"{i*50},{i}\n" for i in range(15000))
            import json
            req = dict(method="exportCsv", name=target.name, source=data)
            self.assertEqual(json.loads(api.request(json.dumps(req))), {"name": target.name})
            self.assertEqual(target.read_bytes(), data.encode())
            api._window.create_file_dialog.return_value = str(target.with_suffix(".py"))
            with self.assertRaises(ValueError):
                api._handle(req)
