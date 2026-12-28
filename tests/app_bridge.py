"""Offline host boundaries for the native editor browser matrix."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
from threading import Event, Lock, local
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]

from ev3libs.testing import ACTIVE, IDLE, RUNNING, STOPPED
from studio.api import request_json
from studio.windows import Bridge
from test_studio_transport import MemoryChannel

CSV_NAME = "R261228100000.csv"
CSV = b"elapsed_ms,p1_pressed\n0,0\n50,1\n"
PORTS = bytes([7, 0, 7, 0, 126, 0, 8, 0, 16, 0, 32, 0, 29, 0, 30, 0])
FILES = {
    CSV_NAME: CSV,
    CSV_NAME[:-4] + ".ok": struct.pack("<ii", len(CSV), 2),
    "R261228090000.csv": CSV,
}


class Channel(MemoryChannel):
    """Read fixture recordings and run chimes using the real EV3 adapter."""

    def exchange(self, frame):
        if frame[4] == 1 and frame[5] in (0x99, 0x94):
            command = frame[5]
            name = frame[8:-1].decode()
            if command == 0x99 and name in ("../prjs", "../prjs/PyRBF"):
                data = (b"PyRBF/\n" if name == "../prjs" else
                        b"".join(f"{'0' * 32} {len(data):08X} {file}\n".encode()
                                 for file, data in FILES.items()))
            elif command == 0x94 and name.rsplit("/", 1)[-1] in FILES:
                data = FILES[name.rsplit("/", 1)[-1]]
            else:
                return super().exchange(frame)
            self.commands.append(frame)
            body = bytes((3, command, 8)) + struct.pack("<IB", len(data), 1) + data
            return struct.pack("<H", len(body) + 2) + frame[2:4] + body
        return super().exchange(frame)


class Host:
    def __init__(self, path):
        self.path = path
        self.bridge = Bridge()
        self.bridge._window = SimpleNamespace(create_file_dialog=self.file_dialog)
        self.last_lesson = None
        self.guide = None
        self.call = local()
        self.release = Event()
        self.monitoring = Event()
        self.interrupted = None

    def file_dialog(self, mode, *, file_types, save_filename=None):
        if mode == "open":
            assert file_types == ("Python (*.py)",)
            return [str(self.last_lesson)]
        assert mode == "save"
        assert file_types == (("CSV (*.csv)" if self.call.method == "exportCsv" else "Python (*.py)"),)
        return str(self.path / save_filename)

    def launch_guide(self, url):
        self.guide = url
        return True

    def channel(self):
        if self.call.scenario == "wrongBrick":
            channel = Channel()
            channel.exchange = lambda _: b"wrong device"
            return channel
        if self.call.method == "stop" and self.call.scenario == "refused":
            channel = Channel()
            channel.exchange = lambda frame: b"\x03\x00" + frame[2:4] + b"\x04"
            return channel
        if self.call.method == "connect":
            return Channel(struct.pack("<2fB", 7.2, 0, 93), PORTS)
        if self.call.method == "ports":
            return Channel(PORTS)
        if self.call.method == "runs":
            return Channel(IDLE, struct.pack("<ii", 6000, 2048))
        if self.call.method == "csv":
            return Channel(IDLE)
        if self.call.method == "stop":
            if self.call.scenario == "stopDuringScan":
                return Channel(ACTIVE, b"", IDLE + bytes(5))
            return Channel(STOPPED)
        if self.call.method == "direct":
            channel = Channel(IDLE, IDLE, b"", IDLE, b"")
            exchange = channel.exchange

            def first_tone(frame):
                reply = exchange(frame)
                if len(channel.commands) == 3:
                    self.monitoring.set()
                    if not self.release.wait(10):
                        raise AssertionError("Stop did not interrupt direct playback")
                return reply

            channel.exchange = first_tone
            return channel
        assert self.call.method == "play", self.call.method
        if self.call.scenario == "stopDuringScan":
            self.monitoring.set()
            if not self.release.wait(10):
                raise AssertionError("Stop did not interrupt the port scan")
            return Channel(PORTS)
        if self.call.scenario == "wiring":
            return Channel(PORTS)
        if self.call.scenario in ("stop", "drop", "idleRefused"):
            channel = Channel(IDLE, IDLE, RUNNING, ACTIVE, ACTIVE, b"", IDLE + bytes(5))
            exchange = channel.exchange

            def during_monitor(frame):
                if self.call.scenario == "idleRefused" and frame[4:6] == bytes([0, 6]):
                    return b"\x03\x00" + frame[2:4] + b"\x04"
                if sum(command[4] == 0 for command in channel.commands) == 3:
                    self.monitoring.set()
                    if not self.release.wait(10):
                        raise AssertionError("The test did not release the monitor")
                    if self.call.scenario == "drop":
                        return b""
                return exchange(frame)

            channel.exchange = during_monitor
            return channel
        assert self.call.scenario == "connected"
        return Channel(IDLE, IDLE, RUNNING, ACTIVE,
                       RUNNING + b"\x01\0\0\x49\x03\0\x01", STOPPED)

    def paired(self):
        if self.call.scenario == "noBluetooth":
            return []
        return [("EV3", 0xAABBCCDDEEFF), ("EV3", 0x11223344EEFF), ("Mouse", 0x1234567890AB)]

    def bluetooth(self, _):
        if self.call.scenario == "noBluetooth":
            raise ConnectionError("Bluetooth adapter unavailable")
        def exchange(frame):
            if self.call.channel is None:
                self.call.channel = self.channel()
            return self.call.channel.exchange(frame)
        return SimpleNamespace(exchange=exchange, timeoutMillis=lambda: 5000, close=lambda: None)

    def android(self, request):
        method = request["method"]
        if method == "guideLink":
            self.launch_guide(request["href"])
            return {}
        if method == "open":
            return {"name": self.last_lesson.name,
                    "source": self.last_lesson.read_text(encoding="utf-8")}
        if method in ("export", "exportCsv"):
            path = self.path / request["name"]
            path.write_text(request["source"], encoding="utf-8")
            return {"name": path.name}
        if method == "interrupt":
            self.interrupted = request["runId"]
            return {}
        channel = None
        if method == "connect":
            if self.call.scenario in ("noBluetooth", "denied"):
                return {"error": {"noBluetooth": "pairFirst", "denied": "allow"}[self.call.scenario]}
            request = {"method": "battery", "scan": True}
            channel = self.channel()
        if method in ("play", "direct", "stop", "ports", "runs", "csv"):
            channel = self.channel()
            channel.stopRequested = lambda: self.interrupted == request.get("runId") and method in ("play", "direct")
        result = json.loads(request_json(json.dumps(request), channel))
        if "battery" in result:
            result["device"] = "Fixture EV3"
        return result

    def dispatch(self, platform, request, scenario):
        method = request["method"]
        if method == "waitMonitor":
            assert self.monitoring.wait(8), "The runtime did not enter the monitor"
            return {"result": {}}
        if method == "release":
            self.release.set()
            return {"result": {}}
        self.call.method, self.call.scenario, self.call.channel = method, scenario, None
        if method in ("play", "direct"):
            self.release.clear()
        if platform == "android":
            result = self.android(request)
        else:
            result = json.loads(self.bridge.request(json.dumps(request)))
        if method == "interrupt":
            self.release.set()
        if method in ("play", "direct"):
            self.monitoring.clear()
        if method == "export" and "name" in result:
            self.last_lesson = self.path / result["name"]
        if method in ("export", "exportCsv") and "name" in result:
            return {"result": result, "file": (self.path / result["name"]).read_text(encoding="utf-8")}
        if method == "guideLink":
            return {"result": result, "url": self.guide}
        return {"result": result}


def main():
    with TemporaryDirectory() as tmp, ThreadPoolExecutor(max_workers=4) as pool:
        host = Host(Path(tmp))
        response_lock = Lock()

        def reply(message):
            try:
                result = host.dispatch(message["platform"], message["request"], message["scenario"])
            except Exception:
                import traceback
                result = {"failure": traceback.format_exc()}
            with response_lock:
                print(json.dumps({"id": message["id"], **result}), flush=True)

        webview = SimpleNamespace(FileDialog=SimpleNamespace(OPEN="open", SAVE="save"))
        with patch("studio.windows.BluetoothChannel", host.bluetooth), \
             patch("studio.windows._paired_devices", host.paired), \
             patch("webbrowser.open", host.launch_guide), patch.dict(sys.modules, webview=webview):
            for line in sys.stdin:
                pool.submit(reply, json.loads(line))
            host.release.set()
            pool.shutdown()


if __name__ == "__main__":
    main()
