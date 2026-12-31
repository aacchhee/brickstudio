"""Small JSON boundary shared by both local views. Never interpret arbitrary Python."""

import ast
import json
import re
from hashlib import sha256

from . import Lesson
from .catalog import BLOCKS, GROUPS, WRITTEN
from .keep import keeps, revised, unwrap, wrap
from .language import MAX_SOURCE_CHARS, composed, every, from_python, node, python_only, validate
from .problems import ends_moving, find, locate, refused

CHIME = [node("start", body=[node("volume", 20), node("beep", 523, .15),
                             node("wait", .1), node("beep", 784, .25)])]


def lesson(request):
    if "source" in request:
        return Lesson(from_python(request["source"]))
    return Lesson(composed(validate(request["program"])))


_latest = (None, None, None, None)


def compiled(project):
    """Reuse the last file while the program is unchanged, so Send follows Check at once."""
    global _latest
    key = json.dumps(project.program, sort_keys=True)
    if key != _latest[0]:
        robot = project.robot()
        _latest = key, robot, *robot.compile_with_ports()
    return _latest[1:]


def indentation_hint(tree, text):
    """Check statement starts only. Continuations and multiline strings are data."""
    # Match Python's universal newlines, including files using lone carriage returns.
    lines = re.split(r"\r\n|[\r\n]", text)
    for statement in sorted((s for s in ast.walk(tree) if isinstance(s, ast.stmt)),
                            key=lambda s: s.lineno):
        line = lines[statement.lineno - 1]
        prefix = line[:statement.col_offset]
        if prefix.isspace() and ("\t" in prefix or len(prefix) % 4):
            return statement.lineno
    return None


class _StopRequested(Exception):
    pass


class _RunControl:
    """Interrupt between EV3 commands, never in the middle of a packet or file transfer."""

    def __init__(self, brick, requested):
        self.brick = brick
        self.requested = requested

    def __getattr__(self, name):
        return getattr(self.brick, name)

    def send_direct_cmd(self, *args, **kwargs):
        if self.requested():
            raise _StopRequested
        return self.brick.send_direct_cmd(*args, **kwargs)


def respond(request, brick=None, *, should_stop=None):
    method = request["method"]
    lang = request.get("lang", "en")
    if method == "init":
        return dict(program=CHIME, blocks=BLOCKS, groups=GROUPS)
    if method == "validatePlans":
        # Exercise the installed parser only. No connection, transfer or execution.
        from .execution import Prepared, PLAN_VERSION
        sound = Prepared(request["sound"], None)
        drive = Prepared(request["drive"], None)
        if (not sound.tones or not drive.threaded or drive.motor_mask != 6 or
                drive.required.devices != {"1": [16, 1], "B": [7, 8], "C": [7, 8]} or
                drive.required.pairs != {("B", "C")}):
            raise ValueError("problem")
        return {"execution": PLAN_VERSION}
    if method == "problems":
        return {"problems": find(request)}
    if method == "check":
        if "program" in request:
            return {"issue": None, "problems": lesson(request) and []}
        # An empty lesson is where everyone starts, not a mistake.
        problems = [p for p in find(request) if p["code"] != "Empty"]
        try:
            text = request["source"]
            if len(text) > MAX_SOURCE_CHARS:
                raise ValueError("The editor accepts up to 40,000 characters")
            tree = ast.parse(text)
            from_python(text)
            hint = indentation_hint(tree, text)
            return {"issue": None, "problems": problems,
                    **({"indent": hint} if hint else {})}
        except (SyntaxError, ValueError, RecursionError, TypeError) as exc:
            syntax = isinstance(exc, SyntaxError)
            line = re.match(r"Line (\d+)", str(exc))
            return {"issue": dict(kind="syntax" if syntax else "unsupported",
                                  line=exc.lineno if syntax else int(line[1]) if line else None,
                                  message=str(exc)),
                    "problems": problems,
                    **({"indent": exc.lineno} if isinstance(exc, IndentationError) else {})}
    if method == "stop":
        from runner import stop_lesson
        return {"stopped": stop_lesson(brick)}
    if method == "runs":
        from ev3libs.capture import runs, available
        return dict(runs=runs(brick), free=available(brick))
    if method == "csv":
        from ev3libs.capture import download_csv
        return dict(source=download_csv(brick, request["name"]))
    if method == "ports":
        from ev3libs.transport import read_ports
        return {"ports": read_ports(brick)}
    if method == "battery":
        level = brick.battery.percentage
        if not 0 <= level <= 100:
            raise ValueError("Check the connected brick")
        result = {"battery": level}
        if request.get("scan"):
            from ev3libs.transport import read_ports
            result["ports"] = read_ports(brick)
        return result
    if method in ("wrap", "unwrap"):
        return {"source": (wrap if method == "wrap" else unwrap)(request["source"])}
    plan = request.get("compiled") if method in ("play", "upload", "direct") else None
    project = None if plan is not None else lesson(request)
    if method == "recordable":
        from ev3libs.capture import MAX_VARIABLES, recordable
        return dict(variables=recordable(project.program), limit=MAX_VARIABLES)
    if method == "convert":
        previous = request.get("previous")
        missing = python_only(project.program)
        if missing and "source" in request:
            # Blocks cannot show these steps, so the lesson stays in Python.
            lines = {}
            unsupported = {id(b) for b in missing}
            line = None
            for b in every(project.program):
                line = getattr(b, "line", line)
                if id(b) in unsupported:
                    lines.setdefault(WRITTEN.get(b["op"], b["op"]), line)
            return dict(program=[], source=request["source"],
                        pythonOnly=[dict(name=name, line=line) for name, line in lines.items()])
        if "source" in request:
            return dict(program=project.program, source=request["source"], keeps=keeps(request["source"]))
        text, kept = revised(project.program, previous)
        return dict(program=project.program, source=text, keeps=kept)
    if method == "simulate":
        try:
            project.program = locate(project.program)
            if request.get("trace") or "field" in request:
                from .preview import preview
                return preview(project.program, request.get("inputs"), request.get("seconds", 10),
                               request.get("field"), request.get("bare"))
            from ev3libs.machine import number
            seconds = round(number(request.get("seconds", 10), .001, 60), 8)
            return project.simulate(request.get("inputs"), seconds)
        except (ValueError, TypeError, ArithmeticError) as error:
            if getattr(error, "block", None) is None:
                raise
            return {"problem": refused(error)}
    if method in ("compile", "play", "upload", "direct", "download", "practice"):
        capture = None
        only = False
        if "capture" in request:
            if method not in ("play", "compile"):
                raise ValueError("captureChannels")
            from ev3libs.capture import Capture
            options = request["capture"]
            capture = Capture(options["channels"], options["period"], options["seconds"],
                              variables=options.get("variables", []), events=options.get("events", False))
            only = options.get("only", False)
            if type(only) is not bool or (only and (capture.variables or capture.events)):
                raise ValueError("captureVariables")
        if plan is not None:
            from .execution import Prepared
            robot = Prepared(plan, capture, only=only)
            image, required = robot.image, robot.required
        elif capture:
            if only:
                from .recording import Recorder
                robot = Recorder(capture)
            else:
                robot = project.robot(capture=capture)
            image, required = robot.compile_with_ports()
        else:
            robot, image, required = compiled(project)
        if method == "download":
            from base64 import b64encode
            return dict(image=b64encode(image).decode("ascii"), size=len(image), mask=robot.motor_mask)
        # Recheck the physical brick even when compilation and upload are cached.
        actual = None
        if method == "play" and required.devices:
            from ev3libs.transport import read_ports
            actual = read_ports(brick)
            problem = required.mismatch(actual)
            if problem:
                return dict(error="wiringMismatch", mismatch=problem, ports=actual)
        running = False
        tones = robot.tones if plan is not None else (not robot.motor_mask and not getattr(robot, "native", False) and
                 all(b["op"] in ("volume", "beep", "wait", "note", "sound")
                     for b in project.program[0]["body"]))
        if method in ("practice", "play", "upload", "direct"):
            if method in ("practice", "direct") and not tones:
                raise ValueError("onlySound")
            if method == "practice":
                from .practice import SimulatedBrick
                return SimulatedBrick().rehearse(image)
            if method == "play":
                # Run on robot is the explicit go-ahead for motion. The brick's own
                # deadlines still apply, and its Back button stops the lesson.
                controlled = _RunControl(brick, should_stop) if should_stop is not None else brick
                try:
                    running = _run(robot, controlled, lang)
                except _StopRequested:
                    # Use the same connection and the normal identity and idle checks.
                    from ev3_dc.exceptions import DirCmdError, SysCmdError
                    try:
                        return respond({"method": "stop"}, brick)
                    except OSError as error:
                        # Preserve the normal lost-link handling for transport errors.
                        if "refused a direct command" not in str(error):
                            raise
                    except (DirCmdError, SysCmdError, RuntimeError, ValueError):
                        pass
                    # A refusal or failed idle check is already a Stop attempt.
                    # A new slot check cannot confirm that the motors stopped.
                    return {"error": "stopFailed"}
            else:
                from runner import _check_timeout, wait_idle
                _check_timeout(brick)
                wait_idle(brick, ())
                if method == "upload":
                    from transfer import transfer
                    transfer(brick, "Lesson", image)
                else:
                    try:
                        _stream_sound(brick, image, should_stop)
                    except _StopRequested:
                        # Silence only direct playback. Never stop another user program.
                        import ev3_dc as ev
                        from rbf import Program
                        from runner import _send
                        wait_idle(brick, ())
                        silence = Program()
                        silence.emit(ev.opSound, ev.BREAK)
                        _send(brick, silence, 0)
                        return {"stopped": True}
        advice = ends_moving(project.program) if method == "compile" else None
        extra = {}
        if method == "compile" and request.get("prepare"):
            from .execution import prepare
            extra["compiled"] = prepare(robot, image, required, tones, capture, only=only)
        return dict(size=len(image), digest=sha256(image).hexdigest(),
                    steps=robot.steps(lang=lang) if plan is None else [], **extra,
                    mask=robot.motor_mask, tones=tones, running=running,
                    **({"recording": capture.name, "maxRows": capture.rows,
                        "requiredKiB": capture.required_kib} if capture else {}),
                    **({"advice": advice} if advice else {}),
                    **({"ports": actual} if actual else {}))
    raise ValueError("Unknown editor action")


class RunFault(RuntimeError):
    """Preserve the step for Python callers and a locale-independent result for Studio."""

    def __init__(self, outcome, step):
        super().__init__(f"{outcome} ({step})")
        self.response = {"error": "problem"}
        # The pinned runner reports the EV3 display line. Only accept known
        # outcomes and their valid ports, never parse the student's step text.
        from outcomes import Result
        for result in Result:
            if result in (Result.ACTIVE, Result.DONE):
                continue
            for port in range(5):
                if not result.valid_port(port):
                    continue
                if (result.message(port) == outcome or
                        result == Result.LOOP_LIMIT and re.fullmatch(r"Loop limit hit \(\d+\)", outcome)):
                    self.response = {"error": "result" + result.name}
                    if port:
                        motor = result in (Result.NO_MOTOR, Result.LOST_MOTOR, Result.NO_ROTATION)
                        self.response["port"] = "ABCD"[port - 1] if motor else port
                    return


def _run(robot, brick, lang):
    """Return True if the lesson goes on by itself, "stopped" if it ended before its last step."""
    from runner import Unconfirmed
    try:
        return bool(robot.run_live(brick, allow_motion=True))
    except Unconfirmed:
        return "stopped"
    except RuntimeError as error:
        # "step 3: No motor on B" means little without the step it names.
        found = re.match(r"step (\d+): (.*)", str(error), re.S)
        if not found:
            raise
        step = robot.steps(lang=lang)[int(found[1]) - 1].split(". ", 1)[1].strip()
        raise RunFault(found[2], step) from error


def _stream_sound(brick, image, should_stop=None):
    """Send only finite tones from a checked sound program. Never send raw student bytes."""
    import time
    from ev3libs.transport import send_tone
    from .practice import SimulatedBrick

    def pause(seconds):
        if should_stop is None:
            time.sleep(max(0, seconds))
            return
        deadline = time.monotonic() + seconds
        while not should_stop():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return
            time.sleep(min(.05, remaining))
        raise _StopRequested

    if should_stop is not None:
        brick = _RunControl(brick, should_stop)
    plan = SimulatedBrick().rehearse(image)
    elapsed = 0
    for at, _, hz, length, volume in plan["events"]:
        pause(at - elapsed)
        # The user may have started a different program during the wait.
        send_tone(brick, volume, hz, round(length * 1000))
        elapsed = at
    pause(plan["seconds"] - elapsed)


def request_json(text, channel=None):
    try:
        if len(text) > 2_000_000:
            raise ValueError("tooLarge")
        request = json.loads(text)
        if channel is None and len(text) > 120000 and request.get("method") != "simulate":
            raise ValueError("tooLarge")
        brick = None
        if channel is not None:
            from .mobile import AndroidBrick
            brick = AndroidBrick(channel)
        result = respond(request, brick, should_stop=getattr(channel, "stopRequested", None))
        return json.dumps(result, allow_nan=False)
    except RunFault as error:
        return json.dumps(error.response)
    except Exception as error:
        result = {"error": str(error) or "Check the lesson or EV3 connection"}
        if channel is not None:
            from .mobile import LinkError
            if isinstance(error, LinkError):
                result["transportError"] = True
        return json.dumps(result)
