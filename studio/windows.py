"""Windows shell for the same local editor, with explicit native dialogs."""

from contextlib import nullcontext
from io import TextIOWrapper
import json
import os
from pathlib import Path
import re
import socket
import struct
import sys
from threading import Lock
from time import monotonic, sleep
from urllib.parse import urlsplit

from ev3_dc.exceptions import DirCmdError, NoEV3, SysCmdError
from ev3libs.transport import PacketBrick

from .api import RunFault, respond
from .language import MAX_SOURCE_CHARS


_WEBVIEW2_CLIENT = r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
_WEBVIEW2_HELP = "https://developer.microsoft.com/microsoft-edge/webview2/"
_WEBVIEW2_MESSAGES = {
    0x09: "Brick Studio needs the Microsoft Edge WebView2 Runtime. Install the Evergreen Runtime from Microsoft, then open Brick Studio again. If your school manages this PC, ask IT to install it.",
    0x14: "Brick Studio trenger Microsoft Edge WebView2 Runtime. Installer Evergreen Runtime fra Microsoft, og åpne Brick Studio på nytt. Hvis skolen administrerer PC-en, be IT om å installere den.",
    0x07: "Brick Studio benötigt die Microsoft Edge WebView2 Runtime. Installiere die Evergreen Runtime von Microsoft und öffne Brick Studio erneut. Wenn deine Schule den PC verwaltet, bitte die IT um die Installation.",
    0x19: "Для Brick Studio нужна среда выполнения Microsoft Edge WebView2. Установите Evergreen Runtime с сайта Microsoft и снова откройте Brick Studio. Если компьютер управляется школой, обратитесь в службу поддержки.",
}


_STARTUP_MESSAGES = {
    0x09: "Brick Studio could not load a Windows component. Extract the latest ZIP into a new local folder and open BrickStudio.exe there. If this continues, ask IT to check .NET Framework 4.8 and application permissions.",
    0x14: "Brick Studio kunne ikke laste inn en Windows-komponent. Pakk ut den nyeste ZIP-filen i en ny lokal mappe og åpne BrickStudio.exe der. Hvis problemet fortsetter, be IT om å sjekke .NET Framework 4.8 og apptillatelsene.",
    0x07: "Brick Studio konnte eine Windows-Komponente nicht laden. Entpacke die neueste ZIP-Datei in einen neuen lokalen Ordner und öffne dort BrickStudio.exe. Falls das Problem bleibt, bitte die IT, .NET Framework 4.8 und die App-Berechtigungen zu prüfen.",
    0x19: "Brick Studio не удалось загрузить компонент Windows. Распакуйте последнюю версию ZIP-архива в новую локальную папку и откройте в ней BrickStudio.exe. Если ошибка повторится, попросите администратора проверить .NET Framework 4.8 и разрешения приложения.",
}


def webview2_installed(registry):
    # The Evergreen installer can register for the current user or all users.
    for root in (registry.HKEY_CURRENT_USER, registry.HKEY_LOCAL_MACHINE):
        for view in (registry.KEY_WOW64_32KEY, registry.KEY_WOW64_64KEY):
            try:
                with registry.OpenKey(root, _WEBVIEW2_CLIENT, 0, registry.KEY_READ | view) as key:
                    version, _ = registry.QueryValueEx(key, "pv")
                if isinstance(version, str) and re.fullmatch(r"[0-9]+(?:\.[0-9]+){3}", version):
                    if any(int(part) for part in version.split(".")):
                        return True
            except OSError:
                continue
    return False


def webview2_message(language_id):
    return _WEBVIEW2_MESSAGES.get(language_id & 0x3ff, _WEBVIEW2_MESSAGES[0x09]) + "\n\n" + _WEBVIEW2_HELP


def show_startup_message(error=None):
    import ctypes
    language_id = ctypes.windll.kernel32.GetUserDefaultUILanguage()
    if error is None:
        message = webview2_message(language_id)
    else:
        message = _STARTUP_MESSAGES.get(language_id & 0x3ff, _STARTUP_MESSAGES[0x09])
        message += f"\n\n{type(error).__name__} · {str(error)[:400]}"
    ctypes.windll.user32.MessageBoxW(None, message, "Brick Studio", 0x10)


def address(value):
    value = value.replace(":", "").replace("-", "").strip().upper()
    if not re.fullmatch(r"[0-9A-F]{12}", value):
        raise ValueError("idHint")
    return ":".join(value[i:i + 2] for i in range(0, 12, 2))


def _paired_devices():
    """Read Windows' paired Classic Bluetooth list without discovery or connection."""
    import ctypes as c
    from ctypes import wintypes as w

    class Search(c.Structure):
        _fields_ = [("size", w.DWORD), ("authenticated", w.BOOL), ("remembered", w.BOOL),
                    ("unknown", w.BOOL), ("connected", w.BOOL), ("inquiry", w.BOOL),
                    ("timeout", w.BYTE), ("radio", w.HANDLE)]

    class Device(c.Structure):
        _fields_ = [("size", w.DWORD), ("address", c.c_ulonglong), ("device_class", w.DWORD),
                    ("connected", w.BOOL), ("remembered", w.BOOL), ("authenticated", w.BOOL),
                    ("last_seen", w.WORD * 8), ("last_used", w.WORD * 8), ("name", w.WCHAR * 248)]

    api = c.WinDLL("bthprops.cpl", use_last_error=True)
    first, following, close = api.BluetoothFindFirstDevice, api.BluetoothFindNextDevice, api.BluetoothFindDeviceClose
    first.argtypes, first.restype = [c.POINTER(Search), c.POINTER(Device)], w.HANDLE
    following.argtypes, following.restype = [w.HANDLE, c.POINTER(Device)], w.BOOL
    close.argtypes, close.restype = [w.HANDLE], w.BOOL
    search = Search(c.sizeof(Search), True, True)
    device = Device(c.sizeof(Device))
    handle = first(c.byref(search), c.byref(device))
    if not handle:
        if c.get_last_error() == 259:  # ERROR_NO_MORE_ITEMS
            return []
        raise c.WinError(c.get_last_error())
    found = []
    try:
        while True:
            if device.authenticated or device.remembered:
                found.append((device.name, device.address))
            if not following(handle, c.byref(device)):
                if c.get_last_error() != 259:
                    raise c.WinError(c.get_last_error())
                return found
    finally:
        close(handle)


def paired_bricks():
    candidates = {}
    for name, number in _paired_devices():
        # Renamed LEGO bricks retain the manufacturer prefix. Keep a manual
        # fallback for other addresses without exposing unrelated device names.
        mac = address(f"{number:012X}")
        if mac.startswith("00:16:53:") or "ev3" in name.casefold():
            candidates[mac] = name.strip() or "EV3"
    return [{"name": name, "address": mac} for mac, name in
            sorted(candidates.items(), key=lambda pair: (pair[1].casefold(), pair[0]))]


class BluetoothChannel:
    """A single RFCOMM stream shared by serialized EV3 requests."""

    def __init__(self, mac):
        self.socket = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
        try:
            self.socket.settimeout(4)
            self.socket.connect((mac, 1))
        except Exception:
            self.close()
            raise

    def close(self):
        # Ask Winsock to end the stream before releasing the RFCOMM handle.
        # A failed dial or an already lost connection may reject shutdown.
        try:
            self.socket.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        try:
            self.socket.close()
        except OSError:
            pass

    def timeoutMillis(self):
        return 8000

    def exchange(self, frame):
        # RFCOMM is a stream. A short read can be only the start of a reply.
        timeout = self.timeoutMillis() / 1000
        deadline = monotonic() + timeout
        self.socket.settimeout(timeout)
        self.socket.sendall(frame)
        data = bytearray()

        def read_to(size):
            while len(data) < size:
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise TimeoutError()
                self.socket.settimeout(remaining)
                chunk = self.socket.recv(size - len(data))
                if not chunk:
                    raise ConnectionError()
                data.extend(chunk)

        read_to(2)
        length = int.from_bytes(data, "little") + 2
        if not 5 <= length <= 1024:
            raise ConnectionError()
        read_to(length)
        return bytes(data)


# A recovery file may contain an entire WebView lesson store.
MAX_RECOVERY_CHARS = 5 * 1024 * 1024


class Bridge:
    def __init__(self):
        self._device = None
        self._channel = None
        self._last_closed = None
        self._lock = Lock()
        self._interrupt = None

    def request(self, raw):
        try:
            # Quoting a JSON workspace in a bridge request can double its size.
            if len(raw) > 2 * MAX_RECOVERY_CHARS + 4096:
                raise ValueError("tooLarge")
            req = json.loads(raw)
            if len(raw) > 8_000_000 and not (
                    req.get("method") == "export" and len(req["source"]) <= MAX_RECOVERY_CHARS):
                raise ValueError("tooLarge")
            if len(raw) > 120000 and req.get("method") not in ("exportCsv", "export") and not (
                    len(raw) <= 2_000_000 and req.get("method") in ("play", "direct", "upload") and "compiled" in req):
                raise ValueError("tooLarge")
            # A Play may already hold the device lock. Only signal this run.
            if req.get("method") == "interrupt":
                self._interrupt = req["runId"]
                return "{}"
            # A slow file picker or network drive must not hold up EV3 Stop.
            if req.get("method") in ("open", "export", "exportCsv", "guideLink", "paired", "bluetoothSettings"):
                return json.dumps(self._handle(req), allow_nan=False)
            with self._lock:
                return json.dumps(self._handle(req), allow_nan=False)
        except RunFault as error:
            return json.dumps(error.response)
        except Exception as error:
            return json.dumps({"error": str(error) or "Check the lesson or connection"})

    def _handle(self, req):
        method = req["method"]
        if method == "guideLink":
            import webbrowser
            link = urlsplit(req["href"])
            if link.scheme != "https" or not link.hostname or link.username is not None:
                raise ValueError("problem")
            if not webbrowser.open(link.geturl()):
                raise ValueError("problem")
            return {}
        if method == "open":
            import webview
            paths = self._window.create_file_dialog(webview.FileDialog.OPEN, file_types=("Python (*.py)",))
            if not paths:
                raise ValueError("cancelled")
            # Check the prefix before decoding a binary file or rejecting a large web page.
            with Path(paths[0]).open("rb") as file:
                prefix = file.read(4096).removeprefix(b"\xef\xbb\xbf").lstrip()
                if prefix.startswith((b"<", b"%PDF-", b"PK\x03\x04")) or b"\0" in prefix:
                    raise ValueError("notPython")
                file.seek(0)
                try:
                    with TextIOWrapper(file, encoding="utf-8-sig") as reader:
                        # A recovery file can hold a full localStorage workspace.
                        limit = MAX_RECOVERY_CHARS if prefix.startswith(b"{") else MAX_SOURCE_CHARS
                        text = reader.read(limit + 1)
                except UnicodeDecodeError:
                    raise ValueError("file") from None
            if len(text) > limit:
                raise ValueError("tooLarge")
            return {"source": text, "name": Path(paths[0]).name}
        if method in ("export", "exportCsv"):
            import webview
            suffix, kind = ((".csv", "CSV (*.csv)") if method == "exportCsv"
                            else (".py", "Python (*.py)"))
            filename = Path(req.get("name") or "my_lesson" + suffix).name
            path = self._window.create_file_dialog(
                webview.FileDialog.SAVE, save_filename=filename, file_types=(kind,))
            if not path:
                raise ValueError("cancelled")
            path = Path(path if isinstance(path, str) else path[0])
            if path.suffix.lower() != suffix:
                raise ValueError("file")
            # Keep the previous file intact on a partial write or failed replace.
            from tempfile import NamedTemporaryFile
            pending = None
            try:
                with NamedTemporaryFile(dir=path.parent, delete=False) as output:
                    pending = Path(output.name)
                    output.write(req["source"].encode("utf-8"))
                    output.flush()
                    os.fsync(output.fileno())
                os.replace(pending, path)
                pending = None
            except OSError:
                raise ValueError("saveError") from None
            finally:
                if pending is not None:
                    pending.unlink(missing_ok=True)
            return {"name": path.name}
        if method == "paired":
            try:
                return {"bricks": paired_bricks()}
            except OSError:
                return {"bricks": [], "unavailable": True}
        if method == "bluetoothSettings":
            os.startfile("ms-settings:bluetooth")
            return {}
        if method == "disconnect":
            self._disconnect()
            return {"disconnected": True}
        if method == "connect":
            return self._connect(req["address"])
        if method not in ("play", "stop", "upload", "direct", "ports", "runs", "csv"):
            return respond(req)
        if self._channel is None:
            raise ValueError("chooseFirst")
        # Like Android, keep the socket but isolate each request's driver
        # state. A refused command can leave a driver lock held.
        brick = PacketBrick(self._channel)
        try:
            run_id = req.get("runId")
            if method in ("play", "direct") and run_id:
                return respond(req, brick, should_stop=lambda: self._interrupt == run_id)
            return respond(req, brick)
        except (DirCmdError, SysCmdError):
            return {"error": "robotRefused"}
        except (NoEV3, OSError, struct.error, RuntimeError) as error:
            message = str(error)
            if message == "captureRetry" or "read-back mismatch" in message or "refused a " in message:
                raise
            if isinstance(error, RuntimeError):
                cause = error.__cause__
                if not isinstance(cause, (NoEV3, OSError, struct.error)) and not message.startswith("invalid EV3 reply"):
                    raise
            self._disconnect()
            return {"error": "interrupted"}

    def _disconnect(self):
        channel, self._channel = self._channel, None
        device, self._device = self._device, None
        if channel is not None:
            channel.close()
            if device:
                self._last_closed = (device, monotonic())

    def _connect(self, value):
        try:
            mac = address(value)
        except (AttributeError, ValueError):
            self._disconnect()
            return {"error": "idHint"}
        same = mac == self._device
        if not same:
            self._disconnect()
        # Reopening the same RFCOMM service immediately after Disconnect can
        # race teardown on the brick. Only retry a read-only connection probe.
        recent = self._last_closed
        reopening = recent and recent[0] == mac and monotonic() - recent[1] < 30
        attempts = 2 if self._channel is not None or reopening else 1
        for attempt in range(attempts):
            failure = "portOpenFailed"
            try:
                if self._channel is None:
                    if attempt:
                        sleep(1)
                    elif reopening:
                        sleep(max(0, 1 - (monotonic() - recent[1])))
                    self._channel = BluetoothChannel(mac)
                failure = "noBatteryReply"
                brick = PacketBrick(self._channel)
                result = respond({"method": "battery"}, brick)
                failure = "portScanFailed"
                result.update(respond({"method": "ports"}, brick))
            except Exception:
                self._disconnect()
                if attempt + 1 == attempts:
                    return {"error": failure}
            else:
                self._last_closed = None
                self._device = mac
                return dict(result, device="EV3 " + mac[-5:], sameTarget=same, canDisconnect=True)


def main(*, verify=False, report=None, check_profile=None, reopen=False):
    if report is None:
        def report(message):
            if verify and sys.stderr is not None:
                print(message, file=sys.stderr, flush=True)

    if os.name == "nt":
        import winreg
        if not webview2_installed(winreg):
            report("Microsoft Edge WebView2 Runtime is missing.")
            if not verify:
                show_startup_message()
            raise SystemExit(1)

    try:
        _start_editor(verify, report, check_profile, reopen)
    except Exception as error:
        if os.name != "nt":
            raise
        if verify:
            import traceback
            report("Windows startup failed\n" + traceback.format_exc())
        else:
            show_startup_message(error)
        raise SystemExit(1) from error


def _start_editor(verify, report, check_profile, reopen):
    import webview
    editor = Path(__file__).resolve().parent / "dist" / "native-editor" / "index.html"
    if not editor.exists():
        raise FileNotFoundError("Missing local editor index.html")
    if getattr(sys, "frozen", False):
        # Group the running window under the installed app's own taskbar identity.
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("org.pyrbf.studio")
    api = Bridge()
    api._window = webview.create_window(
        "Brick Studio", editor.as_uri(), js_api=api,
        width=960, height=600, min_size=(640, 400), maximized=True)
    if not verify:
        try:
            webview.start(gui="edgechromium", private_mode=False)
        finally:
            api._disconnect()
        return

    passed = False

    def smoke():
        nonlocal passed
        try:
            _offline_check(webview, api._window, report, reopen)
            passed = True
        except Exception as error:
            report(f"Windows offline check failed: {error}")
        finally:
            api._window.destroy()

    from tempfile import TemporaryDirectory
    profile = (nullcontext(str(check_profile)) if check_profile is not None else
               TemporaryDirectory(prefix="Brick Studio ", ignore_cleanup_errors=True))
    with profile as path:
        webview.start(smoke, gui="edgechromium", private_mode=False, storage_path=path)
    if not passed:
        raise SystemExit(1)


def _offline_check(webview, view, report, reopen=False):
    """Exercise the packaged editor with no physical brick or external application."""
    from tempfile import TemporaryDirectory
    from time import monotonic, sleep
    from unittest.mock import Mock, patch

    import ev3_dc as ev
    from outcomes import MAGIC

    evaluate = view.evaluate_js

    def require(condition, description):
        if not condition:
            raise RuntimeError(description)

    def until(expression, description, seconds=30):
        deadline = monotonic() + seconds
        while monotonic() < deadline:
            if evaluate(expression):
                return
            sleep(.1)
        raise RuntimeError(description)

    def idle():
        until("!$('tools').inert", "Editor action remained busy")

    def status(key, **values):
        expression = "document.querySelector('footer').textContent"
        until(f"{expression} === t({json.dumps(key)},{json.dumps(values)})", f"Expected status {key}")
        idle()

    def click(button):
        evaluate(f"$('{button}').click()")

    def pair(address):
        click("connect")
        until("$('pair').open", "Pairing dialog did not open")
        if address:
            evaluate(f"$('manualPair').open = true; $('address').value = {json.dumps(address)}; $('pair').querySelector('form').requestSubmit()")
        else:
            require(evaluate("$('pairedBricks').value === '00:16:53:44:55:66'"), "Missing paired brick")
            evaluate("$('pair').querySelector('[value=ok]').click()")

    require(view.events.loaded.wait(30), "WebView2 did not load")
    require(webview.renderer == "edgechromium", "The editor did not use WebView2")
    until("document.querySelector('#simulate:enabled') !== null && document.documentElement.dataset.engine === 'wasm'",
          "Local WebAssembly editor did not initialize", seconds=90)
    # WinForms takes its window icon from the embedded executable resource.
    if getattr(sys, "frozen", False):
        bitmap = view.native.Icon.ToBitmap()
        try:
            for y, rgb in ((18, (85, 228, 187)), (34, (165, 152, 255))):
                color = bitmap.GetPixel(bitmap.Width // 2, bitmap.Height * y // 48)
                require(all(abs(a - b) <= 15 for a, b in zip((color.R, color.G, color.B), rgb)),
                        "Unexpected Windows app icon")
        finally:
            bitmap.Dispose()
        report("Window icon matches both bricks in the app logo.")
    source = "# Første motorøvelse\nrobot.motor_at('A', 1, 'seconds', 20)\n"
    if reopen:
        until(f"$('code').value === {json.dumps(source)} && $('python').getAttribute('aria-pressed') === 'true'",
              "Saved lesson did not survive restarting the executable")
        report("Restored the Python lesson after a full restart.")
        return
    click("compile")
    until("document.querySelector('footer').textContent.replace(/[0-9]+(?=[^0-9]*$)/,'0') === t('compiled',{size:0})",
          "The chime did not compile")
    idle()
    click("simulate")
    until("document.getElementById('events').textContent.includes('784 Hz')", "Chime simulation did not finish")
    idle()
    report("Offline editor compiled and simulated the chime.")

    require(evaluate("document.querySelector('footer').getBoundingClientRect().bottom <= innerHeight + 1"),
            "Check status is below the viewport")
    view.restore()
    view.resize(850, 650)
    until("innerWidth < 1000", "The smaller Windows viewport did not take effect")
    click("menu")
    click("larger")
    click("larger")
    until("$('scale').textContent === '150%' && document.documentElement.classList.contains('narrow')",
          "Compact layout did not apply 150% zoom")
    with patch("webbrowser.open", return_value=True) as launch:
        for language in ("nb", "de", "ru", "en"):
            evaluate(f"$('language').value = '{language}'; $('language').dispatchEvent(new Event('change', {{bubbles:true}}))")
            until(f"document.documentElement.lang === '{language}'", f"Language did not switch to {language}")
            status("langChanged")
            require(evaluate("$('play').getAttribute('aria-label') === t('play')"), "Run label did not localize")
            controls = Path(__file__).parent / "checks" / "controls.js"
            evaluate(controls.read_text(encoding="utf-8"))
            until("!!window.controlsResult", "Panel checks timed out", seconds=90)
            require(evaluate("window.controlsResult") == "passed", str(evaluate("window.controlsResult")))
            click("guides")
            until("$('book')?.open && $('book').dataset.ready === 'true'", "Embedded reader did not start", seconds=45)
            click("manageGuides")
            until("!$('getGuides').hidden && $('getGuides').textContent === t('guideSave')",
                  "Offline guide size and download action missing")
            click("closeDownloads")
            require(evaluate("$('book').querySelector('iframe').title === t('guides')"), "Missing guide label")
            click("guideEditor")
            until("!$('book').open", "Could not return to the editor")
            launch.assert_not_called()
    report("All four languages and the in-app reader worked at 150% zoom in a compact window.")

    with TemporaryDirectory(prefix="Brick Studio Øvelse ") as folder:
        lesson = Path(folder) / "Min første lyd.py"
        saved = Path(folder) / "Lyd på nytt.py"
        csv = Path(folder) / "Måling.csv"
        recording = "elapsed_ms,A_deg\n0,0\n100,20\n"
        lesson.write_text("<!DOCTYPE html>" + "a"*90000, encoding="utf-8-sig")
        with patch.object(view, "create_file_dialog", return_value=(str(lesson),)):
            before = evaluate("JSON.stringify(files.snapshot())")
            click("open")
            status("notPython")
            require(evaluate("!$('warning').hidden && JSON.stringify(files.snapshot()) === " + json.dumps(before)),
                    "A renamed page must show a warning and leave lesson tabs alone")
        report("Renamed HTML rejected with the current lesson intact.")
        lesson.write_text(source, encoding="utf-8-sig", newline="\r\n")
        with patch.object(view, "create_file_dialog", side_effect=[(str(lesson),), str(saved), (str(csv),)]):
            click("open")
            status("opened")
            require(evaluate(f"$('code').value === {json.dumps(source)}"), "The lesson did not reopen as UTF-8")
            click("save")
            status("saved")
            require(respond({"method": "unwrap", "source": saved.read_text(encoding="utf-8")})["source"] == source,
                    "The Python export changed the lesson")
            request = json.dumps({"method": "exportCsv", "name": csv.name, "source": recording})
            evaluate(f"window.pywebview.api.request({json.dumps(request)}).then(result => window.csvResult = JSON.parse(result)); true")
            until(f"window.csvResult?.name === {json.dumps(csv.name)}", "CSV export did not return its filename")
            require(csv.read_bytes() == recording.encode(), "The CSV export changed the measurement data")
    report("Python open, Python save and CSV export passed with Norwegian filenames.")

    brick = Mock()
    brick.protocol = ev.BLUETOOTH
    brick._physical_ev3._socket.gettimeout.return_value = 8
    brick.battery.percentage = 87
    ports = bytes([126, 0] * 8)
    brick.send_direct_cmd.side_effect = [ports, ports, ports, ports, ev.RUNNING + bytes(7),
                                         ev.RUNNING + bytes(3) + bytes([MAGIC, 1, 0, 0]),
                                         b"", ev.STOPPED + bytes(5), ConnectionResetError()]
    first, second, connection = Mock(), Mock(), Mock()
    with patch(__name__ + "._paired_devices", return_value=[("EV3", 0x001653445566)]), \
            patch(__name__ + ".BluetoothChannel", side_effect=[NoEV3(), first, second, connection]) as dial, \
            patch(__name__ + ".PacketBrick", return_value=brick):
        pair("001653112233")
        status("portOpenFailed")
        require(evaluate("$('stopRobot').disabled"), "Rejected pairing enabled Stop")
        pair(None)
        status("battery")
        for link in (first, second):
            click("connect")
            until("$('pair').open", "Disconnect dialog did not open")
            evaluate("$('pair').querySelector('[value=disconnect]').click()")
            status("disconnected")
            link.close.assert_called_once_with()
            pair(None)
            status("battery")
        report("Reconnected twice after Disconnect without starting a program.")
        require(evaluate("$('connect').title.includes('87%')"), "Battery level did not reach the editor")
        click("play")
        until("document.querySelector('footer').textContent === t('wiringMismatch', "
              "{port:'A',need:t('devMotor'),found:t('devEmpty'),hint:''})", "Run did not report the wiring mismatch")
        idle()
        brick.write_file.assert_not_called()
        click("stopRobot")
        status("noLesson")
        click("stopRobot")
        status("robotStopped")
        click("stopRobot")
        status("interrupted")
        require(dial.call_count == 4, "Reopened Bluetooth during Run or Stop")
        connection.close.assert_called_once_with()
        require(evaluate("$('stopRobot').disabled && !$('connect').classList.contains('connected')"),
                "A dropped connection left robot controls enabled")
    report("Simulated Bluetooth checked pairing, wiring, guarded Stop and a dropped connection.")


if __name__ == "__main__":
    main()
