"""Windows shell for the same local editor, with explicit native dialogs."""

from contextlib import nullcontext
import json
import os
from pathlib import Path
import re
import socket
import struct
import sys
from threading import Lock
from urllib.parse import urlsplit

from ev3_dc.exceptions import DirCmdError, NoEV3, SysCmdError
from ev3libs.transport import open_bluetooth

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


class Bridge:
    def __init__(self):
        self._device = None
        self._lock = Lock()
        self._interrupt = None

    def request(self, raw):
        try:
            if len(raw) > 8_000_000:
                raise ValueError("tooLarge")
            req = json.loads(raw)
            if len(raw) > 120000 and req.get("method") != "exportCsv" and not (
                    len(raw) <= 2_000_000 and req.get("method") in ("play", "direct", "upload") and "compiled" in req):
                raise ValueError("tooLarge")
            # A Play may already hold the device lock. Only signal this run.
            if req.get("method") == "interrupt":
                self._interrupt = req["runId"]
                return "{}"
            # A slow file picker or network drive must not hold up EV3 Stop.
            if req.get("method") in ("open", "export", "exportCsv", "guideLink"):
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
            with Path(paths[0]).open(encoding="utf-8-sig") as file:
                try:
                    text = file.read(MAX_SOURCE_CHARS + 1)
                except UnicodeDecodeError:
                    raise ValueError("file") from None
            if len(text) > MAX_SOURCE_CHARS:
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
        if method not in ("connect", "play", "stop", "upload", "direct", "ports", "runs", "csv"):
            return respond(req)
        if method == "connect":
            previous = self._device
            self._device = None
            mac = address(req["address"])
            req = {"method": "battery", "scan": True}
        else:
            mac = self._device
            if not mac:
                raise ValueError("chooseFirst")
        try:
            with open_bluetooth(mac) as brick:
                run_id = req.get("runId")
                if method in ("play", "direct") and run_id:
                    result = respond(req, brick, should_stop=lambda: self._interrupt == run_id)
                else:
                    result = respond(req, brick)
        except (DirCmdError, SysCmdError):
            if method != "connect":
                return {"error": "robotRefused"}
            return {"error": "portOpenFailed"}
        except (NoEV3, OSError, struct.error, RuntimeError) as error:
            message = str(error)
            if message == "captureRetry" or "read-back mismatch" in message or "refused a " in message:
                raise
            if isinstance(error, RuntimeError):
                cause = error.__cause__
                if not isinstance(cause, (NoEV3, OSError, struct.error)) and not message.startswith("invalid EV3 reply"):
                    raise
            self._device = None
            return {"error": "portOpenFailed" if method == "connect" else "interrupted"}
        if method == "connect":
            self._device = mac
            result["device"] = "EV3 " + mac[-5:]
            result["sameTarget"] = previous == mac
        return result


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
    socket.setdefaulttimeout(8)
    editor = Path(__file__).resolve().parent / "dist" / "native-editor" / "index.html"
    if not editor.exists():
        raise FileNotFoundError("Missing local editor index.html")
    api = Bridge()
    api._window = webview.create_window(
        "Brick Studio", editor.as_uri(), js_api=api, width=1250, height=800, min_size=(700, 480))
    if not verify:
        webview.start(gui="edgechromium", private_mode=False)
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

    def until(expression, description, seconds=8):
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
        evaluate(f"$('address').value = {json.dumps(address)}; $('pair').close('ok')")

    require(view.events.loaded.wait(30), "WebView2 did not load")
    require(webview.renderer == "edgechromium", "The editor did not use WebView2")
    until("document.querySelector('#simulate:enabled') !== null && document.documentElement.dataset.engine === 'wasm'",
          "Local WebAssembly editor did not initialize", seconds=45)
    source = "# Første motorøvelse\nrobot.motor_at('A', 1, 'seconds', 20)\n"
    if reopen:
        until(f"$('code').value === {json.dumps(source)} && $('python').getAttribute('aria-pressed') === 'true'",
              "Saved lesson did not survive restarting the executable")
        report("Restored the Python lesson after a full restart.")
        return
    click("compile")
    status("compiled", size=84)
    click("simulate")
    until("document.getElementById('events').textContent.includes('784 Hz')", "Chime simulation did not finish")
    idle()
    report("Offline editor compiled and simulated the chime.")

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
            until("!!window.controlsResult", "Panel checks timed out", seconds=30)
            require(evaluate("window.controlsResult") == "passed", str(evaluate("window.controlsResult")))
            click("guides")
            until("$('book')?.open && $('book').dataset.ready === 'true'", "Embedded reader did not start", seconds=20)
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
    brick.send_direct_cmd.side_effect = [ports, ports, ev.RUNNING + bytes(7),
                                         ev.RUNNING + bytes(3) + bytes([MAGIC, 1, 0, 0]),
                                         b"", ev.STOPPED + bytes(5), ConnectionResetError()]
    connection = Mock()
    connection.__enter__ = Mock(return_value=brick)
    connection.__exit__ = Mock(return_value=False)
    with patch(__name__ + ".open_bluetooth", side_effect=[NoEV3()] + [connection] * 5):
        pair("001653112233")
        status("portOpenFailed")
        require(evaluate("$('stopRobot').disabled"), "Rejected pairing enabled Stop")
        pair("001653445566")
        status("battery")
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
        require(evaluate("$('stopRobot').disabled && !$('connect').classList.contains('connected')"),
                "A dropped connection left robot controls enabled")
    report("Simulated Bluetooth checked pairing, wiring, guarded Stop and a dropped connection.")


if __name__ == "__main__":
    main()
