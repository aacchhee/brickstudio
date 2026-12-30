"""An ideal differential drive on a mat. No hardware, time source or random noise.

Distances are in mm, with x right, y down and positive turns clockwise. The
motor model belongs to the virtual EV3. Its shafts keep turning at a wall.
"""

from math import ceil, cos, degrees, hypot, inf, pi, radians, sin


WIDTH, HEIGHT = 1400, 720
REFLECTION = (0, 8, 22, 35, 62, 47, 78, 17)  # classroom examples, indexed by EV3 colour number
TRACK = [{"type": "wall", "x": 925, "y": 360, "w": 50, "h": 420},
         {"type": "strip", "x": 570, "y": 360, "w": 50, "h": 420, "color": 1}]


def checked(value, low, high):
    if type(value) not in (int, float) or not low <= value <= high:
        raise ValueError("Check the dimensions of the field")
    return value


def ray(x, y, dx, dy, box):
    """First hit on a closed rectangle, including when starting on its edge."""
    near, far = 0, inf
    for start, direction, low, high in ((x, dx, box[0], box[2]), (y, dy, box[1], box[3])):
        if abs(direction) < 1e-12:
            if not low <= start <= high:
                return inf
            continue
        a, b = (low - start) / direction, (high - start) / direction
        near, far = max(near, min(a, b)), min(far, max(a, b))
    return near if far >= near else inf


class Field:
    def __init__(self, config):
        if not isinstance(config, dict):
            raise ValueError("Choose a field")
        self.diameter = checked(config.get("diameter", 56), 20, 120)
        self.drive_ratio = checked(config.get("driveRatio", 1), .05, 10)
        self.stationary = config.get("model") == "bare"
        self.spacing = checked(config.get("spacing", 120), 60, 250)
        self.radius = max(80, self.spacing / 2 + 8)
        self.x = checked(config.get("x", 220), self.radius, WIDTH - self.radius)
        self.y = checked(config.get("y", 360), self.radius, HEIGHT - self.radius)
        self.start = self.heading = radians(checked(config.get("heading", 0), -360, 360))
        self.rate = 0
        self.range_offset = checked(config.get("rangeOffset", 80), 0, self.radius)
        self.color_offset = checked(config.get("colorOffset", 60), -150, 150)
        self.side_offset = checked(config.get("sideOffset", 0), -100, 100)
        self.ports = config.get("ports", "")
        self.sign = config.get("sign", 1)
        if self.ports != "" and not (isinstance(self.ports, str) and len(self.ports) == 2
                                     and len(set(self.ports)) == 2 and set(self.ports) <= set("ABCD")):
            raise ValueError("Choose two wheel ports")
        if type(self.sign) is not int or self.sign not in (-1, 1):
            raise ValueError("Check the wheel direction")
        self.sensors = config.get("sensors", [""] * 4 if self.stationary else ["touch", "gyro", "color", "ultrasonic"])
        if not isinstance(self.sensors, list) or len(self.sensors) != 4 or any(
            s not in ("", "touch", "gyro", "color", "ultrasonic", "infrared") for s in self.sensors
        ):
            raise ValueError("Check the four sensor ports")
        colors = [port for port, sensor in enumerate(self.sensors, 1) if sensor == "color"]
        order = config.get("colorOrder", colors)
        if not isinstance(order, list) or any(type(p) is not int for p in order) or sorted(order) != colors:
            raise ValueError("Check the left to right colour sensor order")
        self.color_order = order
        self.color_spacing = checked(config.get("colorSpacing", 64), 0, 250)
        self.walls, self.strips = [], []
        items = config.get("items", TRACK)
        if not isinstance(items, list) or len(items) > 24:
            raise ValueError("Use up to 24 walls and strips")
        for item in items:
            if not isinstance(item, dict) or item.get("type") not in ("wall", "strip"):
                raise ValueError("Choose a wall or strip")
            w, h = checked(item.get("w"), 10, WIDTH) / 2, checked(item.get("h"), 10, HEIGHT) / 2
            x, y = checked(item.get("x"), w, WIDTH - w), checked(item.get("y"), h, HEIGHT - h)
            box = x - w, y - h, x + w, y + h
            if item["type"] == "wall":
                self.walls.append(box)
            else:
                color = item.get("color")
                if type(color) is not int or not 1 <= color <= 7:
                    raise ValueError("Choose a strip colour")
                reflection = item.get("reflection", REFLECTION[color])
                if type(reflection) is not int or not 0 <= reflection <= 100:
                    raise ValueError("Check the reflected light percentage")
                self.strips.append((box, color, reflection))
        if self.blocked(self.x, self.y):
            raise ValueError("Move the robot away from the wall")
        self.measure()

    def gaps(self, x, y):
        """Vector from the centre to the nearest point on each solid surface."""
        yield -x, 0
        yield WIDTH - x, 0
        yield 0, -y
        yield 0, HEIGHT - y
        for left, top, right, bottom in self.walls:
            yield min(max(x, left), right) - x, min(max(y, top), bottom) - y

    def blocked(self, x, y):
        return any(dx * dx + dy * dy < self.radius ** 2 for dx, dy in self.gaps(x, y))

    def step(self, distance, turn):
        # The chord of a differential-drive arc points along its mid-heading.
        def pose(fraction):
            half = turn * fraction / 2
            chord = 2 * distance * sin(half) / turn if turn else distance * fraction
            return self.x + chord * cos(self.heading + half), self.y + chord * sin(self.heading + half)

        fraction = 1
        x, y = pose(1)
        if self.blocked(x, y):
            # Stop at contact rather than jitter back and forth by one clock tick.
            low, high = 0, 1
            for _ in range(18):
                mid = (low + high) / 2
                if self.blocked(*pose(mid)):
                    high = mid
                else:
                    low = mid
            fraction = low
            x, y = pose(low)
        self.x, self.y = x, y
        self.heading += turn * fraction
        return fraction == 1

    def velocity(self, running, wheels):
        if self.stationary:
            return 0, 0
        left, right, sign = (*self.ports, self.sign) if self.ports else wheels
        scale = sign * 10 * pi * self.diameter * self.drive_ratio / 360  # mm/s per motor speed point
        a, b = running.get(left, (0,))[0] * scale, running.get(right, (0,))[0] * scale
        return (a + b) / 2, (a - b) / self.spacing

    def sync(self, running, wheels):
        """A gyro-rate query immediately after a motor command sees its effect."""
        if "gyro" in self.sensors:
            _, rate = self.velocity(running, wheels)
            self.rate = degrees(rate)
            for port, kind in enumerate(self.sensors, 1):
                if kind == "gyro":
                    self.values[f"gyro_rate{port}"] = round(self.rate)

    def advance(self, dt, running, wheels):
        """Integrate one interval of constant motor speed from the virtual clock."""
        speed, rate = self.velocity(running, wheels)
        before = self.heading
        # Split long steps for collision detection even with very large wheels.
        count = max(1, ceil(abs(speed * dt) / 5), ceil(abs(rate * dt) / .1))
        for _ in range(count):
            if not self.step(speed * dt / count, rate * dt / count):
                break
        self.rate = degrees((self.heading - before) / dt if dt else rate)
        self.measure()

    def distance(self, dx, dy):
        x, y = self.x + self.range_offset * dx, self.y + self.range_offset * dy
        # A single ray from the sensor to the nearest wall or mat boundary.
        limit = min((WIDTH - x if dx > 0 else -x) / dx if abs(dx) > 1e-12 else inf,
                    (HEIGHT - y if dy > 0 else -y) / dy if abs(dy) > 1e-12 else inf)
        for box in self.walls:
            limit = min(limit, ray(x, y, dx, dy, box))
        return max(0, round(limit))

    def measure(self):
        dx, dy = cos(self.heading), sin(self.heading)
        self.contact = touch = False
        for x, y in self.gaps(self.x, self.y):
            if hypot(x, y) <= self.radius + .001:
                self.contact = True
                if dx * x + dy * y >= self.radius / 2:  # front bumper
                    touch = True
        self.values = {}
        self.range = None
        count = self.sensors.count("color")
        for port, kind in enumerate(self.sensors, 1):
            if kind == "touch":
                self.values[f"touch{port}"] = int(touch)
            elif kind == "gyro":
                self.values[f"angle{port}"] = round(degrees(self.heading - self.start))
                self.values[f"gyro_rate{port}"] = round(self.rate)
            elif kind in ("ultrasonic", "infrared"):
                if self.range is None:
                    self.range = self.distance(dx, dy)
                if kind == "ultrasonic":
                    self.values[f"distance{port}"] = self.range
                else:
                    # A relative scale for experiments only. No calibration implied.
                    self.values[f"proximity{port}"] = min(100, round(self.range / 7))
            elif kind == "color":
                index = self.color_order.index(port)
                side = self.side_offset + (index - (count - 1) / 2) * self.color_spacing
                x = self.x + self.color_offset * dx - side * dy
                y = self.y + self.color_offset * dy + side * dx
                color = 6 if 0 <= x <= WIDTH and 0 <= y <= HEIGHT else 0
                reflection = REFLECTION[color]
                for (left, top, right, bottom), value, level in reversed(self.strips):
                    if left <= x <= right and top <= y <= bottom:
                        color, reflection = value, level
                        break
                self.values[f"color{port}"] = color
                self.values[f"reflection{port}"] = reflection

    def read(self, kind, port):
        return self.values.get(f"{kind}{port}")

    def snapshot(self):
        return {"x": round(self.x, 3), "y": round(self.y, 3), "heading": round(degrees(self.heading), 3),
                "contact": self.contact, "range": self.range, "sensors": self.values.copy()}
