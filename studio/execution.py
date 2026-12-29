"""Versioned handoff from the WebAssembly compiler to the installed EV3 runner."""

from base64 import b64decode, b64encode
from hashlib import sha256


# Bump for incompatible changes to the compiler/runner handoff, including
# device requirements, execution limits, recording and Stop semantics.
PLAN_VERSION = 2


def prepare(robot, image, required, tones, capture, *, only=False):
    # Keep native Bluetooth synchronous and interruptible. The worker supplies the
    # same operands as Robot.run_live and NativeLesson.run_live in the pinned ev3-libs.
    plan = dict(version=PLAN_VERSION, image=b64encode(image).decode("ascii"), digest=sha256(image).hexdigest(),
                devices=required.devices, pairs=sorted(required.pairs), mask=robot.motor_mask,
                tones=tones)
    if getattr(robot, "native", False):
        plan.update(kind="threads", count=len(robot._blocks), endless=robot.endless)
    else:
        from robot import _budget, BRAKE_LIMIT_MS, RECHECK_MS, RECHECK_POLLS
        budget = _budget(tuple(robot._actions))
        if robot.motor_mask:
            budget += max(BRAKE_LIMIT_MS, RECHECK_MS * RECHECK_POLLS)
        plan.update(kind="lesson", count=len(robot._actions), budget=budget, limits=robot._loop_limits())
    if capture:
        plan["recording"] = capture.name
        plan["settings"] = dict(capture.settings(), only=only)
    return plan


class Prepared:
    """Only accept a bounded compiled lesson. No paths or transport commands cross this API."""

    def __init__(self, plan, capture, *, only=False):
        from sensors import PortRequirements
        self.image = b64decode(plan["image"], validate=True)
        self.motor_mask = plan["mask"]
        self.count = plan["count"]
        self.tones = plan["tones"]
        self.capture = capture
        self.required = PortRequirements()
        self.required.devices = plan["devices"]
        self.required.pairs = {tuple(pair) for pair in plan["pairs"]}
        if (type(plan["version"]) is not int or plan["version"] != PLAN_VERSION
                or not 28 <= len(self.image) <= 1_000_000
                or self.image[:4] != b"LEGO" or int.from_bytes(self.image[4:8], "little") != len(self.image)
                or sha256(self.image).hexdigest() != plan["digest"]
                or type(self.count) is not int or not 0 <= self.count <= 100000
                or type(self.motor_mask) is not int or not 0 <= self.motor_mask <= 15
                or type(self.tones) is not bool or (self.tones and self.motor_mask)
                or not isinstance(self.required.devices, dict)
                or set(self.required.devices) - set("ABCD1234")):
            raise ValueError("problem")
        for port, types in self.required.devices.items():
            if not isinstance(types, list) or any(type(t) is not int for t in types):
                raise ValueError("problem")
            if port in "ABCD" and types != [7, 8]:
                raise ValueError("problem")
        if any(len(pair) != 2 or not set(pair) <= set(self.required.devices) & set("ABCD")
               for pair in self.required.pairs):
            raise ValueError("problem")
        self.ports = tuple(1 << i for i in range(4) if self.motor_mask >> i & 1)
        self.threaded = plan["kind"] == "threads"
        if self.threaded:
            self.endless = plan["endless"]
            if type(self.endless) is not bool or self.tones:
                raise ValueError("problem")
        else:
            self.budget = plan["budget"]
            self.limits = {int(i): n for i, n in plan["limits"].items()}
            if plan["kind"] != "lesson" or type(self.budget) is not int or self.budget < 0 or capture:
                raise ValueError("problem")
        if capture:
            from ev3libs.capture import NAME
            capture.name = plan["recording"]
            if (plan.get("settings") != dict(capture.settings(), only=only)
                    or not NAME.fullmatch(capture.name) or capture.name.encode() not in self.image
                    or capture.header.encode() not in self.image):
                raise ValueError("captureChannels")
        elif "recording" in plan or "settings" in plan:
            raise ValueError("captureChannels")

    def steps(self, *, lang):
        # The editor already has the full localized preview from the worker.
        return [f"{n}. Step {n}" for n in range(1, self.count + 1)]

    def run_live(self, brick, *, allow_motion=False):
        from runner import run_threads, run_lesson
        if self.motor_mask and allow_motion is not True:
            raise PermissionError("Motion requires Run")
        if self.capture:
            self.capture.preflight(brick)
        if self.threaded:
            return run_threads(brick, self.image, self.ports, self.count, endless=self.endless)
        run_lesson(brick, self.image, self.ports, self.count, self.budget, loop_limits=self.limits)
