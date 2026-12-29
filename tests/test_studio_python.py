"""Programs as students write them, compared with what Python itself does."""

import io
import math
from contextlib import redirect_stdout
from unittest import TestCase

from studio import Lesson, from_python, to_python
from studio.api import respond

PROGRAMS = {
    "fizzbuzz": """
total = 0
for i in range(1, 21):
    if i % 15 == 0:
        print("FizzBuzz")
    elif i % 5 == 0:
        print("Buzz")
    elif i % 3 == 0:
        continue
    else:
        total += i
    if i == 17:
        break
""",
    "functions": """
def area(w, h=2):
    a = w * h
    return a
def big(x):
    if x > 10:
        return True
    return False
def name(n):
    if n == 1:
        return "one"
    return f"no {n}"
a = 5
r = a + area(3) * area(h=4, w=2)
b = 0
if big(r) and not big(a):
    b = 1
s = name(1) + ", " + name(2)
""",
    "names in functions": """
x = 5
def f():
    x = 1
    x += 1
    return x
def g():
    global x
    x = x + 10
y = f() + x
g()
""",
    "several values": """
def ends(numbers):
    return min(numbers), max(numbers)
def doubled(numbers):
    return [2 * n for n in numbers]
low, high = ends([4, 1, 7])
twice = doubled([1, 2, 3])
total = sum(twice)
""",
    "lists": """
xs = [3, 1, 4, 1, 5]
s = 0
for x in xs:
    s += x
avg = s / len(xs)
xs[0] = 9
xs.append(2)
last = xs[-1]
hit = 0
if 4 in xs and 7 not in xs:
    hit = 1
w = ""
for k, c in enumerate(["a", "b"]):
    w += c + str(k)
first = xs.pop(0)
n = len(xs)
z = sum([v * 2 for v in range(5) if v != 2])
part = sum(xs[1:3])
up = sorted(xs)[0]
xs.sort(reverse=True)
top = xs[0]
where = xs.index(2)
out = str(xs)
pairs = 0
for p, q in zip([1, 2, 3], [4, 5, 6]):
    pairs += p * q
""",
    "maths": """
import math
a = 7 // 2
b = -7 // 2
c = 2 ** 10
d = int(-3.7)
e = round(3.14159, 2)
f = min(3, 1, 2) + max(4, 9)
g = math.sqrt(16) + math.floor(2.7)
h = math.sin(math.pi / 2)
j = 1 if a > 2 else 0
k = f"{e:.1f}|{a:02d}"
l, m = 1, 2
l, m = m, l
n = o = 5
y = 0
if 0 < a < 5:
    y = 1
""",
    "while": """
n = 27
steps = 0
while n != 1:
    if n % 2 == 0:
        n = n // 2
    else:
        n = 3 * n + 1
    steps += 1
i = 0
while i < 1500:
    i += 1
else:
    done = 1
""",
}


def python(source):
    names, out = {}, io.StringIO()
    with redirect_stdout(out):
        exec(source, names)  # noqa: S102 (the programs above)
    return {k: v for k, v in names.items() if type(v) in (int, float, str)}, out.getvalue().splitlines()


class PythonPrograms(TestCase):
    def test_results_are_the_same_as_in_python(self):
        for name, source in PROGRAMS.items():
            with self.subTest(name):
                lesson = Lesson(from_python(source))
                run = lesson.simulate(seconds=10)
                names, printed = python(source)
                self.assertTrue(run["complete"])
                for key, value in names.items():
                    got = run["variables"][key]
                    if isinstance(value, str):
                        self.assertEqual(got, value, key)
                    else:
                        self.assertTrue(math.isclose(got, value, rel_tol=1e-6), (key, got, value))
                self.assertEqual([e[2] for e in run["events"] if e[1] == "print"], printed)
                self.assertTrue(lesson.compile())

    def test_exported_python_means_the_same(self):
        for name, source in PROGRAMS.items():
            with self.subTest(name):
                before = to_python(from_python(source))
                again = from_python(before)
                self.assertEqual(Lesson(again).simulate(), Lesson(from_python(source)).simulate())
                # Going back and forth must not make the text grow.
                self.assertEqual(to_python(from_python(to_python(again))), to_python(again))

    def test_a_whole_file_with_a_main_function(self):
        source = """from studio import classroom
import time
SPEED = 30
def turn(robot):
    robot.drive(degrees=90, speed=20, turn=200)
@classroom
def lesson(robot):
    for side in range(2):
        robot.drive(0.5, speed=SPEED)
        turn(robot)
    time.sleep(0.1)
if __name__ == "__main__":
    lesson.run()
"""
        self.assertEqual(Lesson(from_python(source)).simulate()["complete"], True)

    def test_steps_without_a_block_keep_the_text(self):
        reply = respond(dict(method="convert", source="x = 1\nprint(x)\n"))
        self.assertEqual(reply["program"], [])
        self.assertEqual(reply["source"], "x = 1\nprint(x)\n")
        self.assertEqual([s["line"] for s in reply["pythonOnly"]], [2])
        self.assertTrue(respond(dict(method="convert", source="x = 1\nrobot.wait(x)"))["program"])

    def test_max_and_min_of_values_have_a_block(self):
        for source in ("v = 3\nx = max(1, v)", "v = 3\nx = max(-100, min(100, v * 2))", "x = min(3, 1, 2)",
                       "a = [1, 2]\nb = [3, 4]\nfor x, y in zip(a, b):\n    robot.wait(x)"):
            with self.subTest(source):
                self.assertNotIn("pythonOnly", respond(dict(method="convert", source=source)))
        reply = respond(dict(method="convert", source="s = [2, 1]\ns.sort()\nx = max(s)"))
        self.assertEqual([s["name"] for s in reply["pythonOnly"]], ["sort()"])

    def test_searching_and_adding_up_a_list_have_blocks(self):
        source = ("s = [4, 9]\nif 9 in s:\n    robot.write(s.index(9) + 1, 1)\nrobot.write(s.index(9), 2)\n"
                  "robot.write(sum(s) + max(s) - min(s), 3)\nrobot.write(int(-3.5 * s[0] / 4), 4)")
        reply = respond(dict(method="convert", source=source))
        self.assertNotIn("pythonOnly", reply)
        steps = reply["program"][0]["body"]
        self.assertEqual(steps[3]["body"][0]["args"][0], dict(op="find", args=[9, "s"]))
        self.assertEqual([e[2] for e in Lesson(from_python(source)).simulate()["events"]], [2, 1, 18, -3])
        self.assertEqual(from_python(to_python(reply["program"])), reply["program"])

    def test_own_names_do_not_change_what_a_step_does(self):
        def step(op, *args, **more):
            return dict(op=op, args=list(args), **more)

        def written(program):
            events = respond(dict(method="simulate", program=program))["events"]
            return [e[2] for e in events if e[1] == "write"]

        fill = step("append", 4, "s")
        steps = dict(max=[step("most", 5, 6), step("highest", "s")], min=[step("least", 5, 6), step("lowest", "s")],
                     sum=[step("total", "s")], int=[step("trunc", step("divide", 7, 2))])
        cases = []
        for name, values in steps.items():
            for params, inputs in (("a", 3), ("a, b", step("args", 3, 1))):
                for value in values:
                    cases.append([step("define", name, params, body=[step("return", 99)]),
                                  step("start", body=[fill, step("write", value, 1),
                                                      step("write", step("result", name, inputs), 2)])])
        for name in ("time", "math", "random", "studio"):
            cases.append([step("start", body=[step("append", 4, name), step("write", step("find", 4, name), 1),
                                              step("write", step("total", name), 1)])])
        cases.append([step("define", "show", "s, t", body=[step("change", "s", 1), step("write", step("total", "s"), 1),
                                                          step("write", step("variable", "s"), 2)]),
                      step("start", body=[fill, step("call", "show", step("args", 7, 8))])])
        # A list and a variable of one name, and a list whose ä is written as two characters.
        cases.append([step("start", body=[step("set", "s", 3), fill, step("write", step("total", "s"), 1),
                                          step("write", step("size", "s"), 1), step("write", step("variable", "s"), 2)])])
        cases.append([step("start", body=[step("append", 4, "Za\u0308hler"),
                                          step("write", step("find", 4, "Za\u0308hler"), 1),
                                          step("write", step("total", "Za\u0308hler"), 1)])])
        for program in cases:
            with self.subTest(program):
                before = written(program)
                source = respond(dict(method="convert", program=program))["source"]
                back = respond(dict(method="convert", source=source))["program"]
                self.assertEqual(written(back), before)
                self.assertEqual(respond(dict(method="convert", program=back, previous=source))["source"], source)
        # Without such a step the name stays.
        self.assertIn("def max(a)", to_python([cases[0][0], step("start", body=[step("wait", 1)])]))

    def test_a_new_list_step_keeps_the_text_of_the_student(self):
        source = "# My robot\nspeed  =  30      # slow\n\nrobot.write( speed , 1 )\n"
        program = respond(dict(method="convert", source=source))["program"]
        program[0]["body"].append(dict(op="write", args=[dict(op="total", args=["scores"]), 2]))
        text = respond(dict(method="convert", program=program, previous=source))["source"]
        for line in source.splitlines():
            self.assertIn(line, text.splitlines())
        self.assertIn("robot.delete_all('scores')", text)
        self.assertIn("robot.write(sum(scores), 2)", text)
        # An own block that must change its name keeps the lines around it.
        source = "def max(a, b):\n    return  99  # mine\n\n\nx  =  max(3, 1)\nrobot.write( x , 1 )\n"
        program = respond(dict(method="convert", source=source))["program"]
        start = next(stack for stack in program if stack["op"] == "start")
        start["body"].append(dict(op="write", args=[dict(op="most", args=[5, 6]), 2]))
        text = respond(dict(method="convert", program=program, previous=source))["source"]
        for line in ("def max_2(a, b):", "    return  99  # mine", "x = max_2(3, 1)", "robot.write( x , 1 )",
                     "robot.write(max(5, 6), 2)"):
            self.assertIn(line, text.splitlines())

    def test_names_change_only_where_the_meaning_would(self):
        for source in ("time = [4, 2]   # points\nfor t in time:   # each\n    robot.write( t , 1 )\n"
                       "robot.write( max(time) , 2 )\nrobot.wait(1)\n",
                       "def min(a, b):\n    return 7\n\n\ns = [1, 2]\ns.insert(9, 5)\nrobot.write( min(1, 2) , 1 )\n"
                       "robot.write( int(2.7) , 2 )\nrobot.wait(1)\n"):
            with self.subTest(source):
                program = respond(dict(method="convert", source=source))["program"]
                start = next(stack for stack in program if stack["op"] == "start")
                start["body"][-1]["args"][0] = 3
                start["body"].append(dict(op="write", args=[dict(op="trunc", args=[3.5]), 4]))
                text = respond(dict(method="convert", program=program, previous=source))["source"]
                self.assertEqual(text, source.replace("robot.wait(1)", "robot.wait(3)\nrobot.write(int(3.5), 4)"))

    def test_an_input_keeps_its_name_when_its_block_gets_another(self):
        def step(op, *args, **more):
            return dict(op=op, args=list(args), **more)
        x, larger = step("variable", "x"), step("most", 1, 2)
        text = to_python([step("start", body=[step("set", "x", 1), step("write", larger, 1), step("call", "max", 3)]),
                          step("define", "max", "x", body=[step("write", x, 2)])], bare=True)
        self.assertIn("def max_2(x):", text)
        # Text cannot say "remainder of a text". The reader must meet that step, not a wrong name.
        text = to_python([step("start", body=[step("append", 1, "s"), step("write", step("item", 1, "s"), 1)]),
                          step("define", "show", "s", body=[step("write", step("total", "s"), 1), step(
                              "write", step("mod", step("join", "a", "b"), 2), 2)])], bare=True)
        with self.assertRaisesRegex(ValueError, "f-string"):
            from_python(text)

    def test_a_list_that_nothing_fills_is_made_first(self):
        def step(op, *args, **more):
            return dict(op=op, args=list(args), **more)
        total, find = step("write", step("total", "s"), 1), step("write", step("find", 3, "s"), 1)
        for stacks in ([step("start", body=[total])], [step("when_touch", 1, "pressed", body=[find])],
                       [step("start", body=[step("if", step("contains", 1, "s"), body=[total])])]):
            text = to_python(stacks, bare=True)
            self.assertEqual(text.count("delete_all"), 1)
            self.assertEqual(from_python(text)[0]["body"][0], step("delete_all", "s"))
            self.assertEqual(to_python(from_python(text), bare=True), text)
        filled = to_python([step("start", body=[step("append", 3, "s"), total])], bare=True)
        self.assertNotIn("delete_all", filled)

    def test_empty_lists_preserve_the_first_event_poll_after_conversion(self):
        from ev3libs.reader import node
        total = node("total", "scores")
        for stacks in (
            [node("start", body=[node("set", "n", 2), node("set", "reward", total)]),
             node("when_timer", node("divide", 1, node("variable", "n")), body=[node("write", "go", 2)])],
            [node("start", body=[node("set", "tempo_bpm", 60), node("write", total, 1)]),
             node("when", node("equal", node("variable", "tempo_bpm"), 120),
                  body=[node("note", "A4", node("divide", 30, node("variable", "tempo_bpm")))])],
        ):
            with self.subTest(stacks=stacks):
                text = respond(dict(method="convert", program=stacks))["source"]
                self.assertEqual(from_python(text)[0]["body"][1], node("delete_all", "scores"))
                before = respond(dict(method="simulate", program=stacks, seconds=.6))["events"]
                after = respond(dict(method="simulate", source=text, seconds=.6))["events"]
                self.assertEqual(after, before)
                self.assertTrue(respond(dict(method="compile", source=text))["size"])

    def test_a_function_that_calls_itself_is_explained(self):
        reply = respond(dict(method="check", source="def f(n):\n    return f(n - 1)\nx = f(3)"))
        self.assertTrue(reply["problems"])
        self.assertFalse(reply["problems"][0]["code"] in ("Other", "Statement"))
