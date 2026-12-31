"""Protocol tests with an in-memory EV3. There is no discovery or Bluetooth socket."""
import json
import struct
import unittest
from unittest.mock import Mock, patch

from lesson import lesson
from studio.api import CHIME, request_json
from studio.windows import Bridge, address
from ev3libs.testing import ACTIVE, IDLE, RUNNING, STOPPED, PATH


class MemoryChannel:
    def __init__(self, *direct, corrupt=False):
        self.direct = iter(direct)
        self.corrupt = corrupt
        self.file = b""
        self.commands = []

    def timeoutMillis(self):
        return 5000

    def exchange(self, frame):
        self.commands.append(frame)
        if frame[4] == 0:
            body = b"\x02" + next(self.direct)
        else:
            code = frame[5]
            if code == 0x99:  # list
                data = b"PyRBF/\n" if frame[8:] == b"../prjs\0" else b""
                result = b"\x08" + struct.pack("<IB", len(data), 1) + data
            elif code == 0x92:  # create file
                if frame[10:] != PATH.encode() + b"\0":
                    raise ValueError("Unexpected write path")
                result = b"\0\x01"
            elif code == 0x93:  # write
                self.file = frame[7:]
                result = b"\x08\x01"
            elif code == 0x94:  # read back
                data = b"bad" if self.corrupt else self.file
                result = b"\x08" + struct.pack("<IB", len(data), 1) + data
            else:
                raise ValueError(f"Unexpected command {frame.hex()}")
            body = bytes((3, code)) + result
        return struct.pack("<H", len(body) + 2) + frame[2:4] + body


@patch("ev3libs.testing.connection.sleep", lambda _: None)
@patch("runner.time.sleep", lambda _: None)
class StudioLink(unittest.TestCase):
    def test_android_chime_uses_existing_verified_image(self):
        link = MemoryChannel(IDLE, IDLE, RUNNING, ACTIVE,
                             RUNNING + b"\x01\0\0\x49\x03\0\x01", STOPPED)
        result = json.loads(request_json(json.dumps(dict(method="play", program=CHIME)), link))
        self.assertNotIn("error", result)
        self.assertEqual(link.file, lesson().compile())
        self.assertEqual(sum(PATH.encode() in f and f[4] == 0 for f in link.commands), 1)
        self.assertEqual(result["mask"], 0)

    def test_robot_errors_keep_the_correct_port_in_every_language(self):
        from pathlib import Path
        from outcomes import Result
        from studio.api import RunFault
        packs = [p.read_text(encoding="utf-8") for p in (Path(__file__).parents[1] / "studio/locales").glob("*.yml")]
        self.assertEqual(len(packs), 4)
        for outcome in Result:
            if outcome in (Result.ACTIVE, Result.DONE):
                continue
            for port in range(5):
                if outcome.valid_port(port):
                    fault = RunFault(outcome.message(port, limit=100), "test")
                    self.assertEqual(fault.response["error"], "result" + outcome.name)
                    motor = outcome in (Result.NO_MOTOR, Result.LOST_MOTOR, Result.NO_ROTATION)
                    self.assertEqual(fault.response.get("port"), "ABCD"[port-1] if motor else port or None)
                    for pack in packs:
                        self.assertIn("  result" + outcome.name + ":", pack)

    def test_stop_interrupts_a_monitored_run_and_confirms_idle(self):
        link = MemoryChannel(IDLE, IDLE, RUNNING, ACTIVE, ACTIVE, b"", IDLE + bytes(5))
        link.stopRequested = lambda: sum(f[4] == 0 for f in link.commands) >= 4
        result = json.loads(request_json(json.dumps(dict(method="play", program=CHIME)), link))
        self.assertEqual(result, {"stopped": True})
        self.assertEqual([f[5] for f in link.commands if f[4] == 0], [1, 1, 1, 8, 8, 0, 6])

    def test_failed_idle_confirmation_is_not_a_rejected_run(self):
        for refused in (False, True):
            link = MemoryChannel(IDLE, IDLE, RUNNING, ACTIVE, ACTIVE, b"", b"")
            link.stopRequested = lambda: sum(f[4] == 0 for f in link.commands) >= 4
            exchange = link.exchange

            def refuse_idle(frame):
                if refused and frame[4:6] == bytes([0, 6]):
                    return b"\x03\x00" + frame[2:4] + b"\x04"
                return exchange(frame)

            link.exchange = refuse_idle
            result = json.loads(request_json(json.dumps(dict(method="play", program=CHIME)), link))
            if refused:
                self.assertEqual(result, {"error": "stopFailed"})
            else:
                self.assertTrue(result["transportError"])

    def test_stop_before_launch_never_writes_or_starts(self):
        for state in (STOPPED, RUNNING + bytes(7)):
            link = MemoryChannel(state)
            link.stopRequested = lambda: True
            result = json.loads(request_json(json.dumps(dict(method="play", program=CHIME)), link))
            self.assertEqual(result, {"stopped": False})
            self.assertEqual(len(link.commands), 1)
            self.assertFalse(link.file)

    def test_drop_during_stop_is_not_confirmation(self):
        link = MemoryChannel(ACTIVE, b"", b"")
        result = json.loads(request_json('{"method":"stop"}', link))
        self.assertTrue(result["transportError"])
        self.assertNotIn("stopped", result)
        self.assertEqual(len(link.commands), 3)

    def test_windows_interrupt_bypasses_device_lock_and_only_targets_one_play(self):
        bridge = Bridge()
        bridge._device = "AA:BB:CC:DD:EE:FF"
        bridge._channel = Mock()
        with patch("studio.windows.respond", return_value={}) as respond:
            with bridge._lock:
                self.assertEqual(bridge.request('{"method":"interrupt","runId":1}'), "{}")
            for run_id in (1, 2):
                bridge.request(json.dumps(dict(method="play", program=CHIME, runId=run_id)))
                self.assertEqual(respond.call_args.kwargs["should_stop"](), run_id == 1)
        with patch("studio.windows.respond", side_effect=ConnectionError):
            result = json.loads(bridge.request('{"method":"stop"}'))
            self.assertEqual(result, {"error": "interrupted"})
            self.assertIsNone(bridge._device)

    def test_send_only_verifies_the_file_without_starting(self):
        for corrupt in (False, True):
            link = MemoryChannel(IDLE, corrupt=corrupt)
            result = json.loads(request_json(json.dumps(dict(method="upload", program=CHIME)), link))
            self.assertEqual("error" in result, corrupt)
            self.assertEqual(link.file, lesson().compile())
            self.assertEqual(sum(f[4] == 0 for f in link.commands), 1)
            self.assertEqual(link.commands[-1][5], 0x94)

    def test_direct_sound_writes_no_file_and_only_sends_the_two_tones(self):
        from ev3libs.testing import ev
        link = MemoryChannel(IDLE, IDLE, b"", IDLE, b"")
        result = json.loads(request_json(json.dumps(dict(method="direct", program=CHIME)), link))
        self.assertNotIn("error", result)
        self.assertEqual(link.file, b"")
        self.assertTrue(all(f[4] == 0 for f in link.commands))
        self.assertEqual([f[7:] for f in link.commands if f[5:7] == b"\0\0"],
                         [ev.opSound + ev.TONE + ev.LCX(20) + ev.LCX(hz) + ev.LCX(ms)
                          for hz, ms in [(523, 150), (784, 250)]])

    def test_direct_stop_silences_the_first_tone_and_skips_the_next(self):
        from ev3libs.testing import ev
        for slot in (IDLE, RUNNING):
            link = MemoryChannel(IDLE, IDLE, b"", slot, b"")
            link.stopRequested = lambda: len(link.commands) >= 3
            result = json.loads(request_json(json.dumps(dict(method="direct", program=CHIME)), link))
            sounds = [f[7:] for f in link.commands if f[5:7] == b"\0\0"]
            self.assertTrue(sounds[0].startswith(ev.opSound + ev.TONE))
            if slot == IDLE:
                self.assertEqual(sounds[1:], [ev.opSound + ev.BREAK])
                self.assertEqual(result, {"stopped": True})
            else:
                self.assertEqual(len(sounds), 1)
                self.assertIn("error", result)

    def test_active_user_slot_prevents_transmission(self):
        for method, replies in (("upload", [RUNNING]), ("play", [RUNNING, RUNNING + bytes(7)]),
                                ("direct", [RUNNING])):
            link = MemoryChannel(*replies)
            result = json.loads(request_json(json.dumps(dict(method=method, program=CHIME)), link))
            self.assertIn("error", result)
            self.assertEqual(len(link.commands), len(replies))
            self.assertEqual(link.file, b"")

    def test_corrupt_copy_never_started(self):
        link = MemoryChannel(IDLE, corrupt=True)
        result = request_json(json.dumps(dict(method="play", program=CHIME)), link)
        self.assertIn("read-back mismatch", result)
        self.assertFalse(any(PATH.encode() in f and f[4] == 0 for f in link.commands))

    def test_battery_only(self):
        link = MemoryChannel(struct.pack("<2fB", 7.2, 0, 93))
        self.assertEqual(json.loads(request_json('{"method":"battery"}', link)), {"battery": 93})
        self.assertEqual(len(link.commands), 1)

    def test_bad_replies(self):
        for malformed in (b"", b"\x03\0\0\0\x02", bytes(16)):
            link = MemoryChannel()
            link.exchange = lambda request: malformed
            self.assertIn("error", json.loads(request_json('{"method":"battery"}', link)))

    def test_programs_that_cannot_be_sent_never_reach_the_link(self):
        link = MemoryChannel()
        for source, methods in (("robot.move('forward', 1, 'seconds')", ("direct",)),
                                ("for _ in range(2):\n    robot.beep(500, .1)", ("direct",)),
                                ("robot.beep(100, .1)", ("play", "direct", "upload")),
                                ("while True:\n    robot.beep(500, .1)", ("direct",))):
            for method in methods:
                result = json.loads(request_json(json.dumps(dict(method=method, source=source)), link))
                self.assertIn("error", result)
        self.assertEqual(link.commands, [])

    def test_windows_explicit_commands_need_no_overwrite_dialog(self):
        bridge = Bridge()
        bridge._device = "AA:BB:CC:DD:EE:FF"
        bridge._channel = Mock()
        with patch("studio.windows.BluetoothChannel") as connect, patch("studio.windows.respond", return_value={}) as respond:
            for method in ("upload", "play", "direct", "play"):
                request = {"method": method, "program": CHIME}
                self.assertEqual(json.loads(bridge.request(json.dumps(request))), {})
                self.assertEqual(respond.call_args.args[0], request)
                self.assertIs(respond.call_args.args[1]._physical_ev3.channel, bridge._channel)
            connect.assert_not_called()

    def test_windows_no_connection_when_editing_or_cancelling(self):
        bridge = Bridge()
        with patch("studio.windows.BluetoothChannel") as connect:
            result = json.loads(bridge.request(json.dumps(dict(method="compile", program=CHIME))))
            self.assertEqual(result["size"], 84)
            self.assertIn("error", bridge.request('{"method":"play"}'))
            connect.assert_not_called()
        self.assertEqual(address("aabbccddeeff"), "AA:BB:CC:DD:EE:FF")
        with self.assertRaises(ValueError):
            address("not a brick")

    def test_windows_opens_only_explicit_https_guide_links(self):
        bridge = Bridge()
        with patch("webbrowser.open", return_value=True) as launch:
            for url in ("file:///lesson.py", "http://example.org", "https://name@example.org", "https:///bad"):
                result = bridge.request(json.dumps({"method": "guideLink", "href": url}))
                self.assertIn("error", json.loads(result))
            result = bridge.request('{"method":"guideLink","href":"https://example.org/source"}')
        self.assertEqual(json.loads(result), {})
        launch.assert_called_once_with("https://example.org/source")


class PortCheck(unittest.TestCase):
    def test_empty_output_blocks_a_loop_before_any_transfer(self):
        empty_a = bytes([126,0,7,0,7,0,8,0,16,0,32,0,29,0,30,0])
        full_a = bytes([7,0]) + empty_a[2:]
        link = MemoryChannel(empty_a, full_a, empty_a, empty_a)
        source = "for _ in range(3):\n    robot.motor_at('A', 1, 'seconds', 20)"

        def run(code):
            return json.loads(request_json(json.dumps(dict(method="play", source=code)), link))

        with patch("studio.api._run", return_value=False) as start:
            self.assertEqual(run(source)["mismatch"], {"port":"A", "allowed":[7,8], "found":126})
            start.assert_not_called()
            self.assertFalse(run(source)["running"])  # Reconnect the motor.
            self.assertEqual(run(source)["error"], "wiringMismatch")  # Same compiled lesson.
            self.assertFalse(run(source.replace("'A'", "'B'"))["running"])  # Change the code.
            self.assertEqual(start.call_count, 2)
        self.assertEqual(len(link.commands), 4)
        for frame in link.commands:
            self.assertEqual(frame[4:7], bytes([0,16,0]))
            self.assertEqual(frame[7:], b"".join(bytes([153,5,0,address,96+2*i,97+2*i])
                             for i, address in enumerate((16,17,18,19,0,1,2,3))))

    def test_sensor_and_native_loop(self):
        empty = bytes([126,0])*8
        for code, port in [("if robot.pressed(1):\n    robot.beep(440,0.1)", "1"),
                           ("while True:\n    robot.motor_at('C', 0.5, 'seconds', 20)", "C")]:
            link = MemoryChannel(empty)
            result = json.loads(request_json(json.dumps(dict(method="play", source=code)), link))
            self.assertEqual(result["mismatch"]["port"], port)
            self.assertEqual(len(link.commands), 1)
        link = MemoryChannel(empty[:-1])
        failed = json.loads(request_json(json.dumps(dict(method="play", source=code)), link))
        self.assertTrue(failed["transportError"])
        self.assertEqual(len(link.commands), 1)

    def test_named_range_sensor_only_needs_the_chosen_input(self):
        source = "range_port = 4\nrobot.wait_distance(range_port, '<', 15, 'cm')\nrobot.beep(523, 0.15)"
        run = json.dumps(dict(method="play", source=source))
        link = MemoryChannel(bytes([126,0])*7 + bytes([30,0]), bytes([126,0])*8)
        with patch("studio.api._run", return_value=False) as start:
            self.assertFalse(json.loads(request_json(run, link))["running"])
            self.assertEqual(json.loads(request_json(run, link))["mismatch"]["port"], "4")
            start.assert_called_once()

    def test_nxt_sensors_pass_the_port_check(self):
        def check(line, kind):
            link = MemoryChannel(bytes([126,0])*4 + bytes([kind,0]) + bytes([126,0])*3)
            return json.loads(request_json(json.dumps(dict(method="play", source="value = "+line)), link))

        with patch("studio.api._run", return_value=False):
            for line, kinds, wrong in (("robot.distance(1, 'cm')", (30, 5), 2), ("robot.reflection(1)", (29, 2), 5),
                                       ("robot.ambient(1)", (29, 2), 16), ("robot.temperature(1)", (6,), 5),
                                       ("robot.color(1)", (29,), 2)):
                for kind in kinds:
                    self.assertIn("running", check(line, kind), (line, kind))
                self.assertEqual(check(line, wrong)["mismatch"], dict(port="1", allowed=list(kinds), found=wrong))
