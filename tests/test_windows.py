"""Windows startup, file picker and transport behavior without a Windows device."""

import ctypes
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, Mock, patch

from ev3_dc.exceptions import NoEV3
from studio.language import MAX_SOURCE_CHARS
from studio.windows import Bridge, main, webview2_installed


class WindowsStartup(unittest.TestCase):
    @patch.dict(sys.modules, {"webview": MagicMock()})
    def test_failed_replacement_keeps_saved_file(self):
        bridge = Bridge()
        with TemporaryDirectory() as folder:
            path = Path(folder) / "Øvelse.py"
            path.write_bytes(b"old")
            bridge._window = SimpleNamespace(create_file_dialog=lambda *a, **kw: str(path))
            with patch("studio.windows.os.replace", side_effect=OSError("unavailable")):
                reply = json.loads(bridge.request(json.dumps(dict(method="export", source="new"))))
            self.assertEqual(reply, {"error": "saveError"})
            self.assertEqual(path.read_bytes(), b"old")
            self.assertEqual(list(Path(folder).iterdir()), [path])

    def test_stop_while_a_document_provider_is_waiting(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        started, finish = Event(), Event()
        bridge = Bridge()
        bridge._device = "AA:BB:CC:DD:EE:FF"
        bridge._channel = Mock()

        def stalled_read(*args, **kwargs):
            started.set()
            finish.wait(5)
            return None

        bridge._window = SimpleNamespace(create_file_dialog=stalled_read)
        with patch.dict(sys.modules, {"webview": MagicMock()}), patch("studio.windows.BluetoothChannel"), \
                patch("studio.windows.respond", return_value={"stopped": True}), ThreadPoolExecutor(2) as pool:
            opening = pool.submit(bridge.request, '{"method":"open"}')
            try:
                self.assertTrue(started.wait(2))
                stop = pool.submit(bridge.request, '{"method":"stop"}')
                self.assertEqual(json.loads(stop.result(timeout=2)), {"stopped": True})
                self.assertFalse(opening.done())
            finally:
                finish.set()
            self.assertEqual(json.loads(opening.result()), {"error": "cancelled"})


    @staticmethod
    def registry(version=None, *, scope="user", view=1):
        def open_key(root, _path, _reserved, flags):
            if version is None or root != scope or flags != (4 | view):
                raise FileNotFoundError
            return MagicMock()

        return SimpleNamespace(HKEY_CURRENT_USER="user", HKEY_LOCAL_MACHINE="machine",
                               KEY_WOW64_32KEY=1, KEY_WOW64_64KEY=2, KEY_READ=4,
                               OpenKey=Mock(side_effect=open_key),
                               QueryValueEx=Mock(return_value=(version, 1)))

    def test_evergreen_can_be_installed_for_one_user_or_the_machine(self):
        self.assertTrue(webview2_installed(self.registry("131.0.2903.51")))
        self.assertTrue(webview2_installed(self.registry("131.0.2903.51", scope="machine", view=2)))
        for invalid in (None, "0.0.0.0", "", "no version", 1):
            with self.subTest(version=invalid):
                self.assertFalse(webview2_installed(self.registry(invalid)))

    def test_missing_runtime_notifies_in_the_windows_display_language(self):
        for locale, hint in ((0x0809, "needs"), (0x0414, "trenger"), (0x0407, "benötigt"),
                             (0x0419, "нужна"), (0x0411, "needs")):
            with self.subTest(locale=locale):
                win32 = MagicMock()
                win32.kernel32.GetUserDefaultUILanguage.return_value = locale
                webview = Mock()
                with patch("studio.windows.os.name", "nt"), patch.object(ctypes, "windll", win32, create=True):
                    with patch.dict(sys.modules, {"winreg": self.registry(), "webview": webview}):
                        with self.assertRaises(SystemExit) as error:
                            main()
                self.assertEqual(error.exception.code, 1)
                win32.user32.MessageBoxW.assert_called_once()
                _, message, title, _ = win32.user32.MessageBoxW.call_args.args
                self.assertEqual(title, "Brick Studio")
                self.assertIn(hint, message)
                self.assertIn("https://developer.microsoft.com/microsoft-edge/webview2/", message)
                webview.create_window.assert_not_called()

    def test_pythonnet_loader_failure_has_localized_recovery_and_no_ci_dialog(self):
        failure = RuntimeError("Failed to resolve Python.Runtime.Loader.Initialize from Python.Runtime.dll")
        for locale, hint in ((0x0409, "Extract"), (0x0414, "Pakk ut"), (0x0407, "Entpacke"), (0x0419, "Распакуйте")):
            with self.subTest(locale=locale):
                win32 = MagicMock()
                win32.kernel32.GetUserDefaultUILanguage.return_value = locale
                report = Mock()
                with (patch("studio.windows.os.name", "nt"),
                      patch.object(ctypes, "windll", win32, create=True),
                      patch.dict(sys.modules, {"winreg": self.registry("131.0.2903.51")}),
                      patch("studio.windows._start_editor", side_effect=failure)):
                    with self.assertRaises(SystemExit) as error:
                        main()
                    self.assertEqual(error.exception.code, 1)
                    with self.assertRaises(SystemExit) as error:
                        main(verify=True, report=report)
                    self.assertEqual(error.exception.code, 1)
                win32.user32.MessageBoxW.assert_called_once()
                message = win32.user32.MessageBoxW.call_args.args[1]
                self.assertIn(hint, message)
                self.assertIn("BrickStudio.exe", message)
                self.assertIn("Python.Runtime.Loader.Initialize", message)
                report.assert_called_once()
                self.assertIn("Python.Runtime.Loader.Initialize", report.call_args.args[0])


class WindowsBridge(unittest.TestCase):
    def setUp(self):
        self.bridge = Bridge()

    def request(self, method, **args):
        return json.loads(self.bridge.request(json.dumps({"method": method, **args})))

    def test_classic_pairing_api_uses_cached_records_and_closes_search(self):
        from studio.windows import _paired_devices
        dll = Mock()
        def first(search, device):
            self.assertTrue(search._obj.authenticated and search._obj.remembered)
            self.assertFalse(search._obj.inquiry)
            if sys.platform == "win32":
                self.assertEqual(search._obj.size, 40 if ctypes.sizeof(ctypes.c_void_p) == 8 else 32)
                self.assertEqual(device._obj.size, 560)
            device._obj.authenticated = True
            device._obj.name = "Bjørn"
            device._obj.address = 0x001653123456
            return 321
        dll.BluetoothFindFirstDevice.side_effect = first
        dll.BluetoothFindNextDevice.return_value = False
        with patch.object(ctypes, "WinDLL", create=True, return_value=dll), \
                patch.object(ctypes, "get_last_error", create=True, return_value=259):
            self.assertEqual(_paired_devices(), [("Bjørn", 0x001653123456)])
        dll.BluetoothFindDeviceClose.assert_called_once_with(321)

    def test_picker_preserves_renamed_bricks_and_duplicate_names(self):
        records = [("BOBB3E", 0x001653112233), ("EV3", 0x112233445566),
                   ("EV3", 0x001653445566), ("Mouse", 0x998877665544)]
        with patch("studio.windows._paired_devices", return_value=records + [records[1]]), \
                patch("studio.windows.BluetoothChannel") as dial:
            self.assertEqual(self.request("paired")["bricks"], [
                {"name": "BOBB3E", "address": "00:16:53:11:22:33"},
                {"name": "EV3", "address": "00:16:53:44:55:66"},
                {"name": "EV3", "address": "11:22:33:44:55:66"}])
            dial.assert_not_called()
        with patch("studio.windows._paired_devices", side_effect=OSError()):
            self.assertEqual(self.request("paired"), {"bricks": [], "unavailable": True})
        with patch("studio.windows.os.startfile", create=True) as launch:
            self.assertEqual(self.request("bluetoothSettings"), {})
            launch.assert_called_once_with("ms-settings:bluetooth")

    def test_failed_repair_clears_the_previous_device(self):
        connected = "00:16:53:12:34:56"
        self.bridge._device = connected
        previous = self.bridge._channel = Mock()
        with patch("studio.windows.BluetoothChannel", side_effect=NoEV3()) as connect:
            self.assertEqual(self.request("connect", address="00-16-53-65-43-21"), {"error": "portOpenFailed"})
            self.assertEqual(self.request("stop"), {"error": "chooseFirst"})
            connect.assert_called_once_with("00:16:53:65:43:21")
            previous.close.assert_called_once_with()

    def test_dropped_and_short_replies_clear_the_device_without_confirming_stop(self):
        for error in (ConnectionResetError(), NoEV3(), struct.error("short reply"),
                      RuntimeError("invalid EV3 reply. Check the brick")):
            with self.subTest(error=error):
                self.bridge._device = "00:16:53:12:34:56"
                channel = self.bridge._channel = Mock()
                with patch("studio.windows.respond", side_effect=error) as connect:
                    self.assertEqual(self.request("stop"), {"error": "interrupted"})
                    self.assertEqual(self.request("stop"), {"error": "chooseFirst"})
                    connect.assert_called_once()
                    channel.close.assert_called_once_with()

    def test_single_stream_from_battery_through_first_run_and_disconnect(self):
        from tests.test_studio_transport import MemoryChannel, IDLE, RUNNING, ACTIVE, STOPPED, PATH
        from studio.api import respond
        ports = bytes([126, 0]) * 8
        link = MemoryChannel(bytes(8) + bytes([87]), ports, ports, IDLE, IDLE, RUNNING, ACTIVE,
                             RUNNING + bytes([1, 0, 0, 73, 2, 0, 1]), STOPPED, STOPPED)
        packet = bytearray()

        def send(frame):
            self.assertFalse(packet)
            packet.extend(link.exchange(frame))

        def receive(n):
            chunk = bytes(packet[:min(n, 3)])
            del packet[:len(chunk)]
            return chunk

        sock = Mock()
        sock.sendall.side_effect = send
        sock.recv.side_effect = receive
        with patch("studio.windows.socket") as sockets, \
                patch.object(sockets, "socket", return_value=sock) as dial:
            self.assertEqual(self.request("connect", address="001653112233")["battery"], 87)
            self.assertEqual(len(self.request("ports")["ports"]), 8)
            compiled = respond(dict(method="compile", source="robot.note('C4', 0.5)\nrobot.note('E4', 0.5)", prepare=True))
            result = self.request("play", compiled=compiled["compiled"], runId=1)
            self.assertEqual(result.get("mask"), 0, result)
            self.assertEqual(sum(f[4] == 0 and PATH.encode() in f for f in link.commands), 1)
            self.assertEqual(self.request("stop"), {"stopped": False})
            dial.assert_called_once()
            sock.connect.assert_called_once_with(("00:16:53:11:22:33", 1))
            sock.close.assert_not_called()
            self.assertEqual(self.request("disconnect"), {"disconnected": True})
            sock.shutdown.assert_called_once_with(sockets.SHUT_RDWR)
            sock.close.assert_called_once()
            self.assertEqual(self.request("play", compiled=compiled["compiled"]), {"error": "chooseFirst"})

    def test_reopen_after_disconnect_retries_busy_channel_without_starting_a_program(self):
        from tests.test_studio_transport import MemoryChannel
        mac = "001653112233"
        def stream():
            link = MemoryChannel(bytes(8) + bytes([87]), bytes([126, 0]) * 8)
            link.close = Mock()
            return link
        first, second = stream(), stream()
        with patch("studio.windows.BluetoothChannel", side_effect=[first, OSError(), second]) as dial, \
                patch("studio.windows.sleep") as pause:
            self.assertEqual(self.request("connect", address=mac)["battery"], 87)
            self.assertEqual(self.request("disconnect"), {"disconnected": True})
            first.close.assert_called_once_with()
            self.assertEqual(self.request("connect", address=mac)["battery"], 87)
            self.assertEqual(dial.call_count, 3)
            self.assertEqual(pause.call_count, 2)
            self.assertEqual(len(second.commands), 2)
            self.assertEqual(self.request("disconnect"), {"disconnected": True})
            second.close.assert_called_once_with()

    def test_stale_probe_can_reconnect_but_run_never_retries(self):
        from tests.test_studio_transport import MemoryChannel, CHIME
        def channel():
            link = MemoryChannel(bytes(8) + bytes([87]), bytes([126, 0]) * 8)
            link.close = Mock()
            return link
        first, second = channel(), channel()
        mac = "001653112233"
        with patch("studio.windows.BluetoothChannel", side_effect=[first, second]) as dial:
            self.assertFalse(self.request("connect", address=mac)["sameTarget"])
            first.exchange = Mock(side_effect=TimeoutError())
            self.assertTrue(self.request("connect", address=mac)["sameTarget"])
            first.close.assert_called_once()
            second.exchange = Mock(side_effect=ConnectionResetError())
            self.assertEqual(self.request("play", program=CHIME), {"error": "interrupted"})
            second.exchange.assert_called_once()
            second.close.assert_called_once()
            self.assertEqual(dial.call_count, 2)
            self.assertEqual(self.request("ports"), {"error": "chooseFirst"})

    def test_bad_battery_and_port_replies_close_the_socket(self):
        from tests.test_studio_transport import MemoryChannel
        for replies, message in [([b""], "noBatteryReply"), ([bytes(9), b""], "portScanFailed")]:
            channel = MemoryChannel(*replies)
            channel.close = Mock()
            with patch("studio.windows.BluetoothChannel", return_value=channel):
                self.assertEqual(self.request("connect", address="001653112233"), {"error": message})
                channel.close.assert_called_once()
                self.assertIsNone(self.bridge._device)

    def test_file_picker_uses_utf8_and_rejects_invalid_content_and_wrong_extensions(self):
        dialog = SimpleNamespace(OPEN=1, SAVE=2)
        self.bridge._window = Mock()
        choose = self.bridge._window.create_file_dialog
        with TemporaryDirectory(prefix="Øvelse med lyd ") as folder:
            path = Path(folder) / "Første øvelse.py"
            csv = Path(folder) / "Måling.csv"
            with patch.dict(sys.modules, {"webview": SimpleNamespace(FileDialog=dialog)}):
                choose.return_value = (str(path),)
                path.write_bytes("# Første øvelse\r\npass\r\n".encode("utf-8-sig"))
                self.assertEqual(self.request("open"), {"name": path.name, "source": "# Første øvelse\npass\n"})
                boundary = "🤖\r\n" * (MAX_SOURCE_CHARS // 2)
                path.write_bytes(boundary.encode("utf-8-sig"))
                self.assertEqual(self.request("open")["source"], boundary.replace("\r\n", "\n"))
                for invalid in (b"\xef\xbb\xbf\n  <!DOCTYPE html>" + b"x"*200000, b"%PDF-1.7\xff", b"PK\x03\x04", b"\0"):
                    path.write_bytes(invalid)
                    self.assertEqual(self.request("open"), {"error": "notPython"})
                path.write_bytes(b"if x < 2")
                self.assertEqual(self.request("open")["source"], "if x < 2")
                path.write_bytes(b"\xff")
                self.assertEqual(self.request("open"), {"error": "file"})
                path.write_text("x" * (MAX_SOURCE_CHARS + 1), encoding="utf-8")
                self.assertEqual(self.request("open"), {"error": "tooLarge"})
                # A stored workspace can be much larger than the Python it contains.
                saved = json.dumps({"blocks": {"future": '"' * 2100000}, "code": "pass"})
                choose.return_value = str(path)
                self.assertEqual(self.request("export", source=saved), {"name": path.name})
                self.assertEqual(path.read_text(encoding="utf-8"), saved)
                choose.return_value = (str(path),)
                self.assertEqual(self.request("open"), {"name": path.name, "source": saved})
                choose.return_value = str(csv)
                source = "elapsed_ms,A_deg\n0,5\n"
                self.assertEqual(self.request("export", source=source), {"error": "file"})
                self.assertFalse(csv.exists())
                self.assertEqual(self.request("exportCsv", source=source), {"name": csv.name})
                self.assertEqual(csv.read_bytes(), source.encode())
                choose.assert_called_with(dialog.SAVE, save_filename="my_lesson.csv", file_types=("CSV (*.csv)",))
                choose.return_value = None
                self.assertEqual(self.request("open"), {"error": "cancelled"})
