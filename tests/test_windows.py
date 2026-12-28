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

        def stalled_read(*args, **kwargs):
            started.set()
            finish.wait(5)
            return None

        bridge._window = SimpleNamespace(create_file_dialog=stalled_read)
        with patch.dict(sys.modules, {"webview": MagicMock()}), patch("studio.windows.open_bluetooth"), \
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

    def test_failed_repair_clears_the_previous_device(self):
        connected = "00:16:53:12:34:56"
        self.bridge._device = connected
        with patch("studio.windows.open_bluetooth", side_effect=NoEV3()) as connect:
            self.assertEqual(self.request("connect", address="00-16-53-65-43-21"), {"error": "portOpenFailed"})
            self.assertEqual(self.request("stop"), {"error": "chooseFirst"})
            connect.assert_called_once_with("00:16:53:65:43:21")

    def test_dropped_and_short_replies_clear_the_device_without_confirming_stop(self):
        for error in (ConnectionResetError(), NoEV3(), struct.error("short reply"),
                      RuntimeError("invalid EV3 reply. Check the brick")):
            with self.subTest(error=error):
                self.bridge._device = "00:16:53:12:34:56"
                with patch("studio.windows.open_bluetooth", side_effect=error) as connect:
                    self.assertEqual(self.request("stop"), {"error": "interrupted"})
                    self.assertEqual(self.request("stop"), {"error": "chooseFirst"})
                    connect.assert_called_once()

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
                path.write_bytes(b"\xff")
                self.assertEqual(self.request("open"), {"error": "file"})
                path.write_text("x" * (MAX_SOURCE_CHARS + 1), encoding="utf-8")
                self.assertEqual(self.request("open"), {"error": "tooLarge"})
                choose.return_value = str(csv)
                source = "elapsed_ms,A_deg\n0,5\n"
                self.assertEqual(self.request("export", source=source), {"error": "file"})
                self.assertFalse(csv.exists())
                self.assertEqual(self.request("exportCsv", source=source), {"name": csv.name})
                self.assertEqual(csv.read_bytes(), source.encode())
                choose.assert_called_with(dialog.SAVE, save_filename="my_lesson.csv", file_types=("CSV (*.csv)",))
                choose.return_value = None
                self.assertEqual(self.request("open"), {"error": "cancelled"})
