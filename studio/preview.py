"""Observe the existing cooperative machine. Only the virtual device sees a field."""

from bisect import bisect_right

from ev3libs.machine import Machine, Simulator, number

from .notes import written


# Long calculations can have a million steps at the same virtual instant.
# Bound the replay separately from the library's 500-row classroom log.
TRACE_LIMIT = 12000


class Preview(Simulator):
    def __init__(self, inputs, field, bare=None):
        super().__init__(inputs)
        self.series = {}
        for key, value in self.inputs.items():
            if isinstance(value, list):
                times = [number(t, 0) for t, v in value]
                if not times or times[0] or times != sorted(set(times)):
                    raise ValueError("Start at zero and use increasing times")
                self.series[key] = times
        self.field = field
        self.missing_motors = set()
        self.motors = self.attached = None
        if bare is not None:
            if not isinstance(bare, dict):
                raise ValueError("Check the virtual ports")
            motors, sensors = bare.get("motors", []), bare.get("sensors", [""] * 4)
            if (not isinstance(motors, list) or any(p not in tuple("ABCD") for p in motors)
                    or len(set(motors)) != len(motors) or not isinstance(sensors, list)
                    or len(sensors) != 4 or any(
                        s not in ("", "color", "gyro", "touch", "ultrasonic", "infrared") for s in sensors)):
                raise ValueError("Check the virtual ports")
            self.motors, self.attached = motors, sensors
        self.wheels = ("B", "C", 1)
        self.frames = [[0, field.snapshot()]] if field else []
        self.changes = []
        self.latest = {}
        self.outputs = []
        self.observed = {}
        self.missing = set()
        self.truncated = False
        self.cleanup = None
        self.program_stop = False
        self.advancing = False

    def record(self, *change):
        row = [self.now, *change]
        # Only the last state of an instant can be seen. A long calculation must
        # not use up the replay of the drive that follows.
        key = change[0], str(change[1])
        place = self.latest.get(key)
        if place is not None and self.changes[place][0] == self.now:
            self.changes[place] = row
        elif len(self.changes) < TRACE_LIMIT:
            self.latest[key] = len(self.changes)
            self.changes.append(row)
        else:
            self.truncated = True

    def log(self, *event):
        super().log(*event)
        if self.cleanup is None:
            if len(self.outputs) < TRACE_LIMIT:
                self.outputs.append([self.now, *event])
            else:
                self.truncated = True

    def read(self, kind, port=0):
        key = kind + str(port)
        if kind in ("speed", "degrees"):
            if self.motors is not None and port not in self.motors:
                self.missing_motors.add(port)
                return 0
            return super().read(kind, port)
        # The wiring choices have no temperature sensor, so its set value always counts.
        if self.attached is not None and kind not in ("button", "temperature"):
            required = {"touch": "touch", "angle": "gyro", "gyro_rate": "gyro",
                        "distance": "ultrasonic", "proximity": "infrared",
                        "color": "color", "reflection": "color", "ambient": "color"}.get(kind)
            if kind.startswith("rgb_"):
                required = "color"
            if kind.startswith(("remote", "beacon_")):
                required = "infrared"
            if self.attached[int(port) - 1] != required:
                self.missing.add(key)
                value = -1 if kind.startswith("beacon_distance") else 0
                self.observed[key] = value
                return value
        if self.field:
            value = self.field.read(kind, port)
            if value is not None:
                self.snapshot()
                return value
            if kind != "button":
                self.missing.add(key)
        if key in self.series:
            i = bisect_right(self.series[key], self.now) - 1
            return number(self.inputs[key][i][1])
        value = super().read(kind, port)
        self.observed[key] = value
        return value

    def snapshot(self):
        # Keep the final pose and rate at a shared timestamp. Sensor reads
        # may occur sooner than the next animation sample.
        if len(self.frames) >= TRACE_LIMIT and self.now != self.frames[-1][0]:
            self.truncated = True
            return
        frame = [self.now, self.field.snapshot()]
        if self.frames[-1][0] == self.now:
            self.frames[-1] = frame
        else:
            self.frames.append(frame)

    def sync(self):
        if self.field:
            self.field.sync(self.running, self.wheels)
            if self.cleanup is None:
                self.snapshot()

    def motor(self, ports, speeds, duration, power=False):
        if self.motors is not None:
            self.missing_motors.update(set(ports) - set(self.motors))
            pairs = [(p, speed) for p, speed in zip(ports, speeds) if p in self.motors]
            if not pairs:
                return
            ports = "".join(p for p, speed in pairs)
            speeds = [speed for p, speed in pairs]
        super().motor(ports, speeds, duration, power)
        self.sync()
        if self.running:
            self.program_stop = False

    def stop(self, ports):
        if self.motors is not None:
            if self.cleanup is None and not self.advancing:
                self.missing_motors.update(set(ports) - set(self.motors))
            ports = "".join(p for p in ports if p in self.motors)
        active = len(self.running)
        super().stop(ports)
        self.sync()
        if active and not self.running and self.cleanup is None and not self.advancing:
            self.program_stop = True

    def advance(self, seconds):
        if self.field:
            # A motor can finish within a tick (e.g. two different shaft speeds).
            end = self.now + seconds
            running = self.running.copy()
            start = self.now
            for finish in sorted({t for _, t in running.values() if t and start < t < end}):
                self.field.advance(finish - start, running, self.wheels)
                running = {p: state for p, state in running.items() if state[1] != finish}
                start = finish
            self.field.advance(end - start, running, self.wheels)
        # Finishing a timed move is distinct from an explicit stop command.
        self.advancing = True
        try:
            super().advance(seconds)
        finally:
            self.advancing = False
        if self.field and self.now - self.frames[-1][0] >= .009999:
            self.snapshot()

    def finish(self):
        # The machine switches off outputs even if the lesson didn't stop them.
        self.cleanup = list(self.running)
        self.log_length = len(self.trace)
        if self.field:
            self.snapshot()
        super().finish()


class Observer(Machine):
    """Keep execution order, short circuit evaluation and task scheduling in Machine."""

    def __init__(self, program, device):
        super().__init__(program, device)
        self.previous = {}
        self.locations = {}
        self.first_operand = None

    def value(self, v, env):
        result = super().value(v, env)
        if self.first_operand is not None:
            if v is self.first_operand:
                self.first_result = bool(result)
            elif isinstance(v, dict) and v["op"] in ("and", "or") and v["args"][0] is self.first_operand:
                self.both_result = bool(result)
        return result

    def decision(self, block, result, parts=None):
        path = getattr(block, "path", None)
        if path is None:
            return
        key = id(block)
        state = (bool(result), parts)
        if self.previous.get(key) != state:
            self.previous[key] = state
            self.device.record("test", path, bool(result), block["op"], block.line, parts)

    def evaluate(self, v, env, depth):
        block = self.at
        test = block and block["op"] in ("if", "if_else", "until", "wait_until", "drive_until", "motor_until")
        test = test and v is block["args"][int(block["op"] == "motor_until")]
        parts = None
        # "while a and b" is stored as "until not (a and b)". Show the sides as written.
        both = v
        while test and isinstance(both, dict) and both["op"] == "not":
            both = both["args"][0]
        if test and isinstance(both, dict) and both["op"] in ("and", "or") and not self.calls(v):
            # Machine.value is synchronous here. Observe the first operand once.
            # A skipped sensor must never be read just to explain a decision.
            self.first_operand = both["args"][0]
            try:
                result = yield from super().evaluate(v, env, depth)
            finally:
                self.first_operand = None
            skipped = self.first_result == (both["op"] == "or")
            # Without a skipped side the second one decided.
            parts = [self.first_result, None if skipped else self.both_result]
        else:
            result = yield from super().evaluate(v, env, depth)
        if test:
            self.decision(block, result, parts)
        return result

    def condition(self, b, env, depth=0):
        result = yield from super().condition(b, env, depth)
        if b["op"] != "wait_until":     # evaluate() has recorded this one with both sides
            self.decision(b, result)
        return result

    def effect(self, op, a, env):
        delay = super().effect(op, a, env)
        if op == "set" and a[0] not in env:
            self.device.record("variable", a[0], self.variables[a[0]])
        elif op == "wheels":
            ports, sign = self.wheels
            self.device.wheels = (*ports, sign)
            self.device.sync()
            self.device.record("wheels", ports, sign)
        elif op == "reset_degrees":
            for port in a[0]:
                self.device.record("zero", port, self.zeros[port])
        return delay

    def proceed(self, work):
        due = super().proceed(work)
        # Record all stacks that are waiting, including simultaneous moves.
        path = getattr(self.at, "path", None) if due is not None else None
        # A broadcast can restart a receiver and stop_others cancels sleepers
        # without ever resuming their generators.
        for task in self.locations.keys() - self.tasks.keys():
            del self.locations[task]
            self.device.record("at", task, None, None)
        if self.current in self.tasks and self.locations.get(self.current) != path:
            if path:
                self.locations[self.current] = path
            else:
                self.locations.pop(self.current, None)
            self.device.record("at", self.current, path, getattr(self.at, "line", None))
        return due


def preview(program, inputs=None, seconds=10, field=None, bare=None):
    # Match the precision of Simulator.advance so the deadline is reachable.
    seconds = round(number(seconds, .001, 60), 8)
    if field is not None:
        from .field import Field
        if isinstance(field, dict) and field.get("model") == "bare":
            bare = field
        field = Field(field)
    device = Preview(inputs, field, bare)
    result = written(lambda steps: Observer(steps, device).run(seconds))(program)
    result.update(changes=device.changes, outputs=device.outputs, field=device.frames,
                  cleanup=device.cleanup, programStop=device.program_stop,
                  observed=device.observed, missing=sorted(device.missing), truncated=device.truncated)
    if device.missing_motors:
        result["missingMotors"] = sorted(device.missing_motors)
    # Do not present automatic cleanup as the child's command in the run log.
    del result["events"][device.log_length:]
    return result
