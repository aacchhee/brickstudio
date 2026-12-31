"""Every value in every place: blocks, their Python text, typed text and Python itself must agree.

The own blocks here write a line whenever they run, so the comparison sees how often and in which
order they do. python -m tests.test_studio_values 0 4 runs the first of four parts of all lessons,
the suite takes a sample.
"""

from itertools import product
from math import floor
import sys
import unittest

from ev3libs.language import every, validate
from ev3libs.operations import OPERATIONS

from studio.api import respond
from tests.test_studio_names import checked, faults, reply, shown, step

# Typed text. In Python "a or b" is one of the two values, and what stands behind it may not run at all.
BEGIN = """def f(n):
    robot.write(n, 9)
    return n


def yes(n):
    robot.write(n, 8)
    return n > 1


def bump():
    global a
    a += 10
    return a


a = 5
b = 0
s = [3, 5, 7]
"""
PARTS = ("a", "b", "f(2)", "f(0)", "yes(2)", "a > 3", "robot.pressed(1)")
PAIRS = [f"{x} {word} {y}" for x, y in product(PARTS, PARTS) if x != y for word in ("or", "and")]
VALUES = [*PAIRS, "a or b or f(1)", "b or f(0) or f(1)", "b and f(0) or f(1)", "(a or f(1)) and f(2)", "not (a or b)",
          "not f(2)", "not (f(0) or b)", "f(1) if a else f(2)", "f(f(0) or 2)", "yes(f(0) or 2) or b", "bool(f(0) or 2)",
          "f(1) + (b or 4)", "max(b or 4, a and 2)", "(f(2) or 1) > 1 and f(3)", "a < 3 or (f(2) or 1) > 1", "f(3)",
          "bump()", "bump() or 1", "b or bump()", "bump() - a", "a + bump()", "s.pop()", "s.pop() or 1", "b and s.pop()",
          "s.pop() - len(s)", "len(s) - s.pop()", "s.pop() + s.pop()"]
PLACES = ("x = {}\nrobot.write(x, 1)", "robot.write({}, 1)", "x = 10\nx += {}\nrobot.write(x, 1)",
          "x = 10\nx -= {}\nrobot.write(x, 1)", "x = 10\nx *= {}\nrobot.write(x, 1)", "robot.write(1 + ({}), 1)",
          "robot.write(({}) * 2, 1)", "robot.write(-({}), 1)", "robot.write(({}) / 2, 1)", "robot.write(7 % (({}) + 1), 1)",
          "robot.write(({}) > 3, 1)", "robot.write(5 == ({}), 1)", "robot.write(1 < ({}) < 6, 1)", "robot.write(1 < 2 < ({}), 1)",
          "robot.write(max({}, 3), 1)", "robot.write(min(3, {}), 1)", "robot.write(sum([1, {}]), 1)", "robot.write(int({}), 1)",
          "robot.write(round({}), 1)", "robot.write(abs({}), 1)", "x = bool({})\nrobot.write(x, 1)", "robot.write(not ({}), 1)",
          "s.append({})\nrobot.write(s[3], 1)", "s.insert(0, {})\nrobot.write(s[0], 1)", "s[1] = {}\nrobot.write(s[1], 1)",
          "s[1] += {}\nrobot.write(s[1], 1)", "robot.write(({}) in s, 1)", "robot.write(({}) not in s, 1)",
          "robot.write(s.count({}), 1)", "if ({}) in s:\n    robot.write(s.index({}), 1)", "robot.write(({}) in (1, 5), 1)",
          "robot.write(({}) in range(3), 1)", "robot.write(f({}), 1)", "robot.write(f({}) + 1, 1)",
          "def g(n):\n    return {}\nrobot.write(g(1), 1)", "def g(m, n):\n    robot.write(n, 1)\ng(f(6), {})",
          "if {}:\n    robot.write('yes', 1)\nelse:\n    robot.write('no', 1)",
          "if b:\n    robot.write('b', 1)\nelif {}:\n    robot.write('yes', 1)",
          "for i in range(3):\n    robot.write({}, 1)", "n = 0\nwhile n < 2 and ({}):\n    n += 1\n    robot.write(n, 1)",
          "n = 0\nwhile not (n > 1 or ({})):\n    n += 1\n    robot.write(n, 1)",
          "n = 0\nwhile (({}) or 1) and n < 2:\n    n += 1\n    robot.write(n, 1)", "x, y = {}, 4\nrobot.write(x + y, 1)",
          "robot.write(s[1] if ({}) else 2, 1)", "robot.write(6 if ({}) else 2, 1)", "robot.write(1 if b else {}, 1)",
          "robot.write(a + ({}), 1)", "robot.write(({}) + a, 1)", "robot.write(sum(s) + ({}), 1)", "a += {}\nrobot.write(a, 1)",
          "x, y = a, {}\nrobot.write(x - y, 1)", "s[0] = {}\nrobot.write(sum(s), 1)", "robot.write(f(6) + ({}), 1)", "robot.write(({}) - f(6), 1)", "x, y = f(6), {}\nrobot.write(x - y, 1)",
          "x = y = {}\nrobot.write(x + y, 1)", "s[f(1)] = {}\nrobot.write(s[1], 1)", "s[f(1)] += {}\nrobot.write(s[1], 1)",
          "robot.write(s[({}) % 3], 1)", "s[({}) % 3] = 9\nrobot.write(sum(s), 1)", "s.insert(f(1), {})\nrobot.write(s[1], 1)",
          "robot.write({}, f(2))", "for v in [1, {}, 3]:\n    robot.write(v, 1)", "s = [{}, 2]\nrobot.write(sum(s), 1)",
          "s = [i + ({}) for i in range(2)]\nrobot.write(s[1], 1)", "for i in range(f(1), f(3)):\n    robot.write(i, 1)",
          "robot.write(f(6) > 1 and ({}) and f(4) > 1, 1)", "robot.write(6 in (f(6), {}), 1)", "robot.write(s.pop() + ({}), 1)",
          "robot.write(({}) + s.pop(), 1)", "x = b and s.pop() or {}\nrobot.write(x + len(s), 1)")
WORDS = ("t", "u", "t or u", "t and u", "u or t", "say(t) or u", "say(u) or t", "t or say(u)", "say(u) and t",
         "'x' if u else t", "u or say(u) or say(t)", "say(say(u) or t)")
WORD_PLACES = ("robot.write({}, 1)", "x = {}\nrobot.write(x, 1)", "x = 'x'\nx += {}\nrobot.write(x, 1)",
               "robot.write('x' + ({}), 1)", "robot.write(f\"{{}}!\", 1)", "robot.write(len({}), 1)", "robot.write(({}) == 'go', 1)",
               "robot.write(({}) != '', 1)", "robot.write(bool({}), 1)", "robot.write(not ({}), 1)", "robot.write(say({}), 1)",
               "w = ['go']\nw.append({})\nrobot.write(w[1], 1)\nrobot.write(({}) in w, 2)\nrobot.write(w.index({}), 3)",
               "robot.write(str({}), 1)", "robot.write(({}) * 2, 1)", "if {}:\n    robot.write('yes', 1)")


def typed():
    for place, value in product(PLACES, VALUES):
        yield BEGIN + place.replace("{}", value) + "\n"
    for place, value in product(WORD_PLACES, WORDS):
        yield BEGIN + "\n\ndef say(m):\n    robot.write(m, 7)\n    return m\n\n\nt = 'go'\nu = ''\n" + place.replace(
            "{}", value) + "\n"


def filled(op, key, value):
    """A block with one input filled in, or None if it is a menu or a name."""
    args = {k: v[0] if isinstance(v, list) else v for k, v in OPERATIONS[op]["args"].items()}
    if isinstance(OPERATIONS[op]["args"][key], list) or str(args[key]).startswith("@"):
        return None
    args.update({k: "s" for k, v in args.items() if str(v).startswith("@")}, **{key: value})
    if op in ("append", "insert", "contains", "find") and key != "value":
        args["value"] = 3
    return step(op, *args.values())


def built():
    """Every block that takes a value, with "and", "or", "not" or the answer of an own block in each input."""
    x, y, less = step("variable", "x"), step("variable", "y"), step("less", 2, step("variable", "x"))
    look, no, yes = step("result", "look", 5), step("result", "look", 0), step("result", "sees", 2)
    touch, word = step("pressed", 1, "pressed"), step("result", "says", "go")
    simple = (x, y, less, look, no, yes, touch, word)
    values = [step(op, a, b) for a, b in product(simple, simple) if a is not b for op in ("or", "and")]
    values += [step("not", step("or", no, y)), step("and", step("or", y, look), step("not", no)), look, word, yes,
               step("or", step("result", "look", step("or", no, x)), y), step("not", look)]
    places = [lambda v: [step("write", v, 1)], lambda v: [step("set", "z", v), step("write", step("variable", "z"), 1)],
              lambda v: [step("change", "x", v), step("write", x, 1)], lambda v: [step("call", "show", v)],
              lambda v: [step("call", "two", step("args", look, v))], lambda v: [step("write", step("result", "gives", v), 1)],
              lambda v: [step("wait_until", step("or", v, True)), step("write", 1, 1)],
              lambda v: [step("if", v, body=[step("write", "yes", 1)])],
              lambda v: [step("if_else", step("not", v), body=[step("write", "no", 1)], otherwise=[step("write", "yes", 1)])],
              lambda v: [step("set", "z", 0), step("until", step("or", step("greater", step("variable", "z"), 1), v), body=[
                  step("change", "z", 1), step("write", step("variable", "z"), 1)])],
              lambda v: [step("set", "z", 0), step("until", step("not", step("or", step("less", step("variable", "z"), 2), v)),
                                                   body=[step("change", "z", 1), step("write", step("variable", "z"), 1),
                                                         step("if", step("greater", step("variable", "z"), 4),
                                                              body=[step("stop", "this stack")])])]]
    for op, spec in OPERATIONS.items():
        if op in ("and", "or", "not", "choose", "args", "power", "decimals", "occurs", "copies", "result", "variable", "random",
                  "timer", "atan2", "pairs", "nothing", "is_none", "bits", "gcd", "power_mod", "letter",
                  "part", "members", "groups", "to_number", "inside", "pair", "pair_of", "unpair") or {"@table", "@array"} & {v for v in spec["args"].values() if isinstance(
                      v, str)} or spec.get("family") or spec["kind"] not in ("value", "bool") and op not in (
                      "append", "insert", "replace"):
            continue
        for key in spec["args"]:
            if filled(op, key, 0):
                places.append(lambda v, op=op, key=key: [step("write", filled(op, key, v), 1)] if gives_value(op) else [
                    filled(op, key, v), *(step("write", step("item", i, "s"), i) for i in (1, 2, 3))])
    n = step("variable", "n")
    helpers = [step("define", "look", "n", body=[step("write", n, 9), step("return", n)]),
               step("define", "sees", "n", body=[step("write", n, 8), step("return", step("greater", n, 1))]),
               step("define", "says", "n", body=[step("write", n, 7), step("return", n)]),
               step("define", "show", "n", body=[step("write", n, 6)]),
               step("define", "two", "m, n", body=[step("write", step("variable", "m"), 5), step("write", n, 6)])]
    first = [step("set", "x", 5), step("set", "y", 0), *(step("append", i, "s") for i in (3, 5, 1))]
    for place, value in product(places, values):
        used = [step("start", body=[*first, *place(value)]), *helpers,
                step("define", "gives", "n", body=[step("return", step("or", n, value))])]
        called = {b["args"][0] for b in every(used[:1]) if b["op"] in ("call", "result")}
        if "gives" in called:
            called |= {b["args"][0] for b in every(used[-1:]) if b["op"] == "result"}
        yield [s for s in used if s["op"] == "start" or s["args"][0] in called]


def shared():
    """Own blocks that read and change what the same step uses, in both of its inputs."""
    x, n = step("variable", "x"), step("variable", "n")
    own = dict(bump=[step("change", "x", 10), step("return", x)], twice=[step("return", step("multiply", x, 2))],
               put=[step("append", n, "s"), step("return", n)], left=[step("return", step("size", "s"))],
               swap=[step("replace", 1, "s", n), step("return", step("size", "s"))],
               show=[step("write", n, 9), step("return", n)])
    helpers = [step("define", name, "n", body=body) for name, body in own.items()]
    values = [x, step("item", 1, "s"), step("size", "s"), step("total", "s"), step("find", 5, "s"),
              *(step("result", name, 4) for name in own), step("result", "put", x),
              step("minus", step("result", "bump", 0), x), step("plus", step("size", "s"), step("result", "put", 2))]
    small = lambda v: step("plus", step("mod", v, 2), 1)      # noqa: E731
    places = (lambda a, b: step("write", step("minus", a, b), 1), lambda a, b: step("write", step("less", a, b), 1),
              lambda a, b: step("write", step("most", a, b), 1), lambda a, b: step("write", step("join", a, b), 1),
              lambda a, b: step("write", a, small(b)), lambda a, b: step("change", "x", step("minus", a, b)),
              lambda a, b: step("set", "x", step("multiply", a, b)), lambda a, b: step("append", step("plus", a, b), "s"),
              lambda a, b: step("insert", a, small(b), "s"), lambda a, b: step("replace", small(a), "s", b),
              lambda a, b: step("write", step("contains", step("minus", a, b), "s"), 1),
              lambda a, b: step("write", step("and", step("less", a, 4), step("less", 4, b)), 1),
              lambda a, b: step("write", step("or", step("less", a, 4), step("less", 4, b)), 1),
              lambda a, b: step("repeat", small(a), body=[step("write", b, 1)]),
              lambda a, b: step("if", step("less", a, b), body=[step("write", "yes", 1)]),
              lambda a, b: step("until", step("less", 40, step("plus", a, x)), body=[
                  step("change", "x", 9), step("write", b, 1)]))
    for place, a, b in product(places, values, values):
        body = [step("set", "x", 1), *(step("append", i, "s") for i in (3, 5, 7)), place(a, b),
                step("write", x, 2), step("write", step("items", "s"), 3)]
        called = {v["args"][0] for v in every(body) if v["op"] == "result"}
        yield [step("start", body=body), *(s for s in helpers if s["args"][0] in called)]


def gives_value(op):
    """A value block, unlike a step."""
    return OPERATIONS[op]["kind"] in ("value", "bool")


class Robot:
    """What a lesson writes when Python itself runs it."""

    def __init__(self, touch=0):
        self.lines, self.touch, self.space = [], touch, {}

    def write(self, value, line=1):
        self.lines.append(["write", value, 0, 10 * (line - 1), "normal"])

    def pressed(self, port, state="pressed"):
        return bool(self.touch) == (state == "pressed")

    def wait_until(self, condition):
        assert condition

    def call(self, name, value):
        return self.space[name](*value if isinstance(value, tuple) else [value])

    result = call

    def args(self, *values):
        return values

    def join(self, a, b):
        return str(a) + str(b)

    def length(self, text):
        return len(str(text))

    def round(self, value):
        return floor(value + .5)

    def math(self, name, value):
        return dict(abs=abs, floor=floor)[name](value)

    def size(self, name):
        return len(self.space[name])

    def item(self, i, name):
        assert i > 0
        return self.space[name][i - 1]

    def items(self, name):
        return "[" + ", ".join(map(str, self.space[name])) + "]"

    def append(self, value, name):
        self.space.setdefault(name, []).append(value)

    def insert(self, value, i, name):
        assert i > 0
        self.space[name].insert(i - 1, value)

    def replace(self, i, name, value):
        assert i > 0
        self.space[name][i - 1] = value

    def stop(self, what):
        raise StopIteration


def block_faults(program):
    """Everything that does not agree about a lesson of blocks."""
    try:
        validate(program)
        checked_first, result = checked(program), shown(program)
        text = reply("convert", program=program)["source"]
    except ValueError as error:
        return [str(error)]
    found = faults(program)
    if isinstance(checked_first, int) and isinstance(result, list):
        lines = python(text)
        if not alike(result, lines):
            found.append(f"simulated {result}, Python {lines}")
    return found and [*found, text]


def python(source):
    robot = Robot()
    robot.space.update(robot=robot)
    try:
        exec(compile(source, "lesson", "exec"), robot.space)
    except StopIteration:
        pass
    return robot.lines


def alike(a, b):
    """Two screens show the same. The robot counts yes as 1, and has one kind of number."""
    return isinstance(a, list) and len(a) == len(b) and all(
        x[2:] == y[2:] and isinstance(x[1], str) == isinstance(y[1], str) and (
            x[1] == y[1] or not isinstance(x[1], str) and abs(x[1] - y[1]) < 1e-6) for x, y in zip(a, b))


def typed_faults(source):
    """Wrong results of a typed lesson. A line that is refused with a reason is right too."""
    try:
        expected = python(source)
    except (IndexError, ValueError) as error:       # the lesson stops there
        expected = str(error)
    try:
        back = reply("convert", source=source)
        out = respond(dict(method="simulate", source=source))
        respond(dict(method="compile", source=source))
    except ValueError as error:
        return None if error.args else ["refused without a reason"]
    lines = out["problem"]["code"] if "problem" in out else [e[1:] for e in out["events"]]
    found = [] if alike(lines, expected) or isinstance(lines, str) and isinstance(expected, str) else [f"Python {expected}, simulated {lines}"]
    if "pythonOnly" not in back and shown(back["program"]) != lines:
        found.append(f"simulated {lines}, as blocks {shown(back['program'])}")
    return found


class EveryValue(unittest.TestCase):
    def test_typed_text_does_what_python_does(self):
        for i, source in enumerate(typed()):
            if i % 47 == 0:
                with self.subTest(source=source):
                    self.assertFalse(typed_faults(source))

    def test_blocks_and_their_text_do_the_same(self):
        for i, program in enumerate(built()):
            if i % 89 == 0:
                with self.subTest(program=program):
                    self.assertEqual(block_faults(program), [])

    def test_own_blocks_change_what_the_step_uses(self):
        for i, program in enumerate(shared()):
            if i % 23 == 0:
                with self.subTest(program=program):
                    self.assertEqual(block_faults(program), [])


def run(name, lessons, test, part, parts):
    count = bad = refused = 0
    for i, lesson in enumerate(lessons):
        if i % parts == part:
            count += 1
            try:
                found = test(lesson)
            except Exception as error:
                found = [f"{type(error).__name__}: {error}"]
            refused += found is None
            if found:
                bad += 1
                print(name, i, *found, sep="\n    ")
    print(count, name + ",", refused, "refused,", bad, "with a fault")


if __name__ == "__main__":
    part, parts = map(int, sys.argv[1:])
    run("typed", typed(), typed_faults, part, parts)
    run("built", built(), block_faults, part, parts)
    run("shared", shared(), block_faults, part, parts)
