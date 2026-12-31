"""Recording uses the same editor and cable checks, never the ordinary image cache."""

import json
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

    def test_passive_signals_bracket_sampling_without_changing_lesson_sound_or_motors(self):
        from base64 import b64decode
        import ev3_dc as ev
        from panel import COLORS
        from rbf import IMAGE, THREAD
        from studio.execution import Prepared
        from ev3libs.capture import Capture

        def compile_capture(only):
            reply = respond(dict(method="compile", source="robot.motor_at('D', 1, 'seconds', 20)",
                                 capture=dict(CONFIG, only=only), prepare=True))
            plan = reply["compiled"]
            return plan, b64decode(plan["image"])

        def signal(color, hz, ms):
            return (ev.opUI_Write + ev.LED + ev.LCX(COLORS.index(color)) +
                    ev.opSound + ev.TONE + ev.LCX(25) + ev.LCX(hz) + ev.LCX(ms))

        start, end = signal("orange", 880, 100), signal("green", 440, 240)
        plan, image = compile_capture(True)
        self.assertEqual(plan["mask"], 0)
        self.assertEqual(set(plan["devices"]), {"B", "4"})
        prepared = Prepared(json.loads(json.dumps(plan)), Capture(CONFIG["channels"], 50, 600), only=True)
        self.assertEqual(prepared.image, image)
        supervisor = image[THREAD.unpack_from(image, IMAGE.size)[0]:THREAD.unpack_from(image, IMAGE.size + THREAD.size)[0]]
        self.assertEqual(supervisor.count(start), 1)
        self.assertEqual(supervisor.count(end), 1)
        self.assertLess(supervisor.index(ev.opObject_Start + ev.LCX(3)), supervisor.index(start))
        self.assertLess(supervisor.index(start), supervisor.index(ev.opObject_Start + ev.LCX(2)))
        self.assertLess(supervisor.index(ev.opObject_Stop + ev.LCX(3)), supervisor.index(end))
        self.assertLess(supervisor.index(end), supervisor.index(ev.opStrings + ev.NUMBER_FORMATTED))
        plan, lesson = compile_capture(False)
        self.assertEqual(plan["mask"], 8)
        self.assertNotIn(start, lesson)
        self.assertNotIn(end, lesson)

    def test_three_temperature_sensors_together(self):
        from base64 import b64decode
        config = dict(CONFIG, period=500, channels={port: "temperature" for port in "123"})
        plan = respond(dict(method="compile", source="robot.wait(12)", capture=dict(config, only=True), prepare=True))["compiled"]
        self.assertIn(b"elapsed_ms,p1_temperature_C,p2_temperature_C,p3_temperature_C\n", b64decode(plan["image"]))
        self.assertEqual({port: list(kinds) for port, kinds in plan["devices"].items()}, {"1": [6], "2": [6], "3": [6]})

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

    def test_choose_state_from_either_editor_and_check_prepared_settings(self):
        from studio.execution import Prepared
        from ev3libs.capture import Capture
        source = "rate = 0.625\nopen_gate = True\nlabel = 'go'\nrobot.wait(1)"
        blocks = respond(dict(method="convert", source=source))["program"]
        for lesson in (dict(source=source), dict(program=blocks)):
            choices = respond(dict(method="recordable", **lesson))
            self.assertEqual(choices["variables"], {"rate": "v_rate", "open_gate": "v_open_gate"})
            options = dict(CONFIG, variables=["rate", "open_gate"])
            plan = respond(dict(method="compile", **lesson, capture=options, prepare=True))["compiled"]
            plan = json.loads(json.dumps(plan))
            self.assertIn(b",v_rate,v_open_gate\n", Prepared(plan, Capture(
                CONFIG["channels"], 50, 600, variables=options["variables"])).image)
            for changed in ([], ["open_gate", "rate"]):
                with self.assertRaisesRegex(ValueError, "captureChannels"):
                    Prepared(plan, Capture(CONFIG["channels"], 50, 600, variables=changed))
            for change in ({"only": True}, {"variables": ["label"]}, {"variables": ["old_rate"]}):
                with self.assertRaisesRegex(ValueError, "captureVariables"):
                    respond(dict(method="compile", **lesson, capture=options | change))

    def test_recording_keeps_timing_and_student_variables_in_both_editors(self):
        source = ("score = 0\nrobot.note('C4', 60 / tempo_bpm)\nrobot.mark(1)\n"
                  "tempo_bpm = 60\nrobot.wait(60 / tempo_bpm)")
        blocks = respond(dict(method="convert", source=source))["program"]
        for lesson in (dict(source=source), dict(program=blocks)):
            result = respond(dict(method="simulate", **lesson))
            self.assertEqual(result["events"][-1], [0.5, "mark", 1])
            self.assertEqual(result["seconds"], 1.5)
            options = dict(CONFIG, variables=["score"], events=True)
            plan = respond(dict(method="compile", **lesson, capture=options, prepare=True))["compiled"]
            self.assertEqual(plan["settings"], dict(options, only=False))
            self.assertEqual(plan["version"], 3)

    def test_python_locals_stay_private_after_note_conversion(self):
        source = "def play():\n    tone = 0.2\n    robot.note('C4', tone)\nplay()"
        self.assertEqual(respond(dict(method="recordable", source=source))["variables"], {})
        with self.assertRaisesRegex(ValueError, "captureVariables"):
            respond(dict(method="compile", source=source, capture=dict(CONFIG, variables=["tone"])))

    def test_marker_conversion_and_independent_options(self):
        from base64 import b64decode
        request = dict(source="gain = 0.5\nrobot.mark(6)\nrobot.mark(6)")
        blocks = respond(dict(method="convert", **request))["program"]
        self.assertEqual(blocks[0]["body"][-1], dict(op="mark", args=[6]))
        self.assertEqual(respond(dict(method="convert", program=blocks))["source"].strip(), request["source"])
        self.assertEqual(respond(dict(method="simulate", program=blocks))["events"],
                         [[0, "mark", 6], [0, "mark", 6]])
        original = respond(dict(method="compile", **request))
        for events in (True, False):
            for variables in ([], ["gain"]):
                config = dict(CONFIG, events=events, variables=variables)
                reply = respond(dict(method="compile", program=blocks, capture=config, prepare=True))
                plan = reply["compiled"]
                self.assertEqual(plan["settings"], dict(config, only=False))
                header = "elapsed_ms," + ("event,event_seq," if events else "") + "p4_range_mm,B_deg,B_speed_pct"
                self.assertIn((header + (",v_gain" if variables else "") + "\n").encode(), b64decode(plan["image"]))
                with self.assertRaisesRegex(ValueError, "captureChannels"):
                    respond(dict(method="play", compiled=json.loads(json.dumps(plan)), capture=dict(config, events=not events)))
        self.assertEqual(respond(dict(method="compile", **request)), original)
        with self.assertRaisesRegex(ValueError, "captureVariables"):
            respond(dict(method="compile", **request, capture=dict(CONFIG, only=True, events=True)))

    @patch("runner.time.sleep", lambda _: None)
    def test_prepared_marker_run_interruption_overflow_and_timeout(self):
        from ev3libs.testing import RUNNING, ACTIVE
        from outcomes import Result
        from studio.api import RunFault
        from tests.test_studio_native import status, ENDED

        request = dict(source="robot.mark(1)", capture=dict(CONFIG, events=True))
        plan = respond(dict(method="compile", prepare=True, **request))["compiled"]
        play = dict(method="play", compiled=json.loads(json.dumps(plan)), **request)

        def device(*monitor):
            return fake_brick(PORTS, IDLE, struct.pack("<ii", 6000, 6000), IDLE, IDLE, RUNNING, *monitor)

        self.assertEqual(respond(play, device(status(RUNNING), ENDED))["running"], "stopped")
        with self.assertRaises(RunFault) as error:
            respond(play, device(status(RUNNING, 0, Result.EVENT_FULL, 1), ENDED))
        self.assertEqual(error.exception.response, {"error": "resultEVENT_FULL"})
        with patch("runner.WATCH_SECONDS", 0):
            self.assertTrue(respond(play, device(status(RUNNING)))["running"])
        stopped = device(ACTIVE, b"", IDLE + bytes(5))
        self.assertEqual(respond(play, stopped, should_stop=lambda: stopped.send_direct_cmd.call_count >= 6),
                         {"stopped": True})
        unready = fake_brick(bytes([125, 0]) * 8)
        self.assertEqual(respond(play, unready)["error"], "wiringMismatch")
        unready.write_file.assert_not_called()
