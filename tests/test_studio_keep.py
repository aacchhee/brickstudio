"""Switching between blocks and Python leaves the student's own text alone."""
import ast
import json
import random
import unittest

from studio import from_python
from studio.api import respond
from studio.keep import comments, edited, keeps, meaning, unwrap, wrap
from studio.language import HEAD, TAIL, to_python, validate
from tests.test_studio_python import PROGRAMS

EVENTS = """# Three stacks
with robot.start():
    while True:
        robot.led("green")

        robot.wait(0.5)   # half a second
        robot.led("red")

with robot.when_touch(1, "pressed"):
    robot.beep(1000, 1)

with robot.when_distance(4, "<", 15, "cm"):
    robot.image("smile")
"""
SIDES = """import math

def side(cm, speed):  # one side
    '''Drive.'''
    robot.drive(cm/10, speed=speed)


score = 0
for i in range(4):
    side(30, 25)
    score += 1
    if score > 2:
        robot.beep(500, .1)
    elif score == 2:
        # two
        robot.led("red")
    else:
        robot.led('green')
print("done",
      score)
"""
WHOLE = HEAD.replace(": ClassroomRobot", "") + """    robot.volume(20)

    robot.beep(330, .15)  # low
""" + TAIL
BEEP = {"op": "beep", "args": [700, 0.1]}


# Lessons in a student's own spacing, with names that mean several things and with lists.
OWN = {
    "limits": """# keep the speed in range
fast  =  35     # percent
turn = min( 90 , max(-90, fast * 3) )

robot.write( turn , 1 )
for i in range( 2 ):
    robot.write( "round " + str(i) , 2 )   # each round

    fast  -=  5
""",
    "lists": """times = [4, 9 , 2]     # seconds
if 9 in times :      # there
    robot.write( times.index(9) , 1 )
else :
    # not there
    robot.write( "none" , 1 )
for t in times :
    robot.write( t , 2 )
robot.write( sum(times)/len(times) , 3 )
last = times.pop()   # shorter now
robot.write( int( last / 2 ) , 4 )
""",
    "own max": """def max(a, b):      # my own
    if a > b :
        big = a
    else :
        big = b
    return  big


x  =  max(3, 1)      # three
robot.write( x , 1 )
""",
    "one name": """x = 4       # a variable

def tick( n ) :
    robot.write( n , 1 )


def add(x):         # and an input
    return  x + 1


tick( add(3) )
tick( x )
robot.wait( 1 )
""",
    "shared": """total = 0
def add(n):
    global total     # from outside
    total  +=  n


for i in range(1,4):
    add( i )
robot.write( total , 1 )
""",
    "yes and no": """hit = robot.pressed( 1 )     # touch
hits = 0
while hits < 3  and  not hit :
    hits  +=  2 > 1      # yes is 1
ok = hits > 1  or  hit
robot.write( ok , 1 ) ; robot.write( hits , 2 )
name = 'go'
name  +=  "!"
robot.write( name , 3 )
""",
    "own names": """def countdown( start ) :
    for i in range( 3 ) :    # three steps
        robot.write( start - i , 1 )


speeds = [20 , 30 , 40]   # slow to fast
for i in range( 3 ) :
    robot.write( speeds[i] , 2 )
countdown( 9 )
""",
    "two values": """def ends( a , b ) :     # both
    return  a - 1 , b + 1


low , high = ends( 3 , 4 )
robot.write( high - low , 1 )
""",
    "gives back": """def five( ) :
    robot.write( 1 , 1 )
    return  5      # five


robot.write( five( ) , 2 )    # show
if robot.color( 3 ) == "red" :   # stop
    robot.write( five( ) + 1 , 3 )
""",
    "list input": """def largest( values ) :
    return  max( values )     # built in


scores = [3 , 8]     # points

robot.write( largest( scores ) , 1 )
robot.wait( 1 )
""",
}


def every_edit(source):
    """The lesson with one step or number changed in blocks, and the first and last line that may change."""
    lines, program = {}, from_python(source)
    for n in ast.walk(ast.parse(source)):       # from the outside in
        if isinstance(n, ast.stmt):
            lines[n.lineno] = lines.get(n.lineno) or (n.lineno, n.end_lineno)
        if isinstance(n, ast.If) and n.orelse and isinstance(n.orelse[0], ast.If):
            lines[n.orelse[0].lineno] = lines[n.lineno]     # a new step after "elif" makes it "else" and "if"

    def found(blocks, path):
        for i, block in enumerate(blocks):
            yield block, [*path, i]
            for field in ("body", "otherwise"):
                yield from found(block.get(field, ()), [*path, i, field])

    for block, path in found(program, []):
        line = getattr(block, "line", None)
        if line is None:
            continue
        edits = [lambda body, i, k=k: body[i]["args"].__setitem__(k, 6)
                 for k, v in enumerate(block["args"]) if type(v) in (int, float)]
        if len(path) > 1:
            edits += [lambda body, i: body.insert(i + 1, {"op": "beep", "args": [700, 0.1]}),
                      lambda body, i: body.insert(i + 1, {"op": "set", "args": ["tick", 7]})]
        for edit in edits:
            new = json.loads(json.dumps(program))
            body = new
            for at in path[:-1]:
                body = body[at]
            edit(body, path[-1])
            yield *lines.get(line, (line, line)), new


# Blocks have no lists as inputs and only one value to give back, and a name means one thing in the whole lesson.
# The student hears before switching to blocks that the text will change.
TOLD = {"list input", "own names", "two values"}


def every_cut(source):
    """The lesson with one step or value taken out in blocks, which can leave a lesson that does not work."""
    program = from_python(source)

    def found(blocks, path):
        for i, block in enumerate(blocks):
            if len(path) or block["op"] != "start":
                yield [*path, i]
            for k, v in enumerate(block["args"]):
                if isinstance(v, dict):
                    yield from values(v, [*path, i, "args", k])
            for field in ("body", "otherwise"):
                yield from found(block.get(field, ()), [*path, i, field])

    def values(v, path):
        yield path
        for k, inner in enumerate(v["args"]):
            if isinstance(inner, dict):
                yield from values(inner, [*path, "args", k])

    for path in list(found(program, [])):
        new = json.loads(json.dumps(program))
        body = new
        for at in path[:-1]:
            body = body[at]
        if len(path) > 1 and path[-2] == "args":
            body[path[-1]] = "?"
        else:
            del body[path[-1]]
        yield new


def change(source, edit):
    program = json.loads(json.dumps(from_python(source)))
    edit(program)
    return program, edited(program, source)


def bodies(blocks):
    for block in blocks:
        for field in ("body", "otherwise"):
            if field in block:
                yield block[field]
                yield from bodies(block[field])


class OwnText(unittest.TestCase):
    def test_an_unchanged_program_keeps_every_character(self):
        for source in (EVENTS, SIDES, WHOLE, "robot.beep(500, 1.0)"):
            self.assertTrue(keeps(source))
            self.assertEqual(edited(from_python(source), source), source)
            self.assertEqual(respond(dict(method="convert", source=source))["source"], source)

    def test_reordering_conditions_changes_the_first_handler(self):
        source = """n = 0
def step():
    global n
    n += 1
    return n == 1
with robot.when(step()):
    robot.write('a', 1)
with robot.when(step()):
    robot.write('b', 1)
"""
        start, definition, first, second = from_python(source)
        changed = [start, definition, second, first]
        text = respond(dict(method="convert", program=changed, previous=source))["source"]
        events = respond(dict(method="simulate", source=text, seconds=.1))["events"]
        self.assertEqual(events, respond(dict(method="simulate", program=changed, seconds=.1))["events"])
        self.assertIn("b", events[0])

    def test_reordering_starts_changes_the_values_seen_by_events(self):
        source = """with robot.start():
    n = 2
with robot.start():
    n = 3
with robot.when(n == 2):
    robot.write('go', 2)
"""
        first, second, event = from_python(source)
        changed = [second, first, event]
        text = respond(dict(method="convert", program=changed, previous=source))["source"]
        self.assertEqual(from_python(text), changed)
        self.assertEqual(respond(dict(method="simulate", source=text))["events"],
                         respond(dict(method="simulate", program=changed))["events"])

    def test_only_the_changed_line_is_new(self):
        _, text = change(EVENTS, lambda p: p[1]["body"][0]["args"].__setitem__(0, 800))
        self.assertEqual(text, EVENTS.replace("1000", "800"))
        _, text = change(EVENTS, lambda p: p[2]["args"].__setitem__(2, 20))
        self.assertEqual(text, EVENTS.replace("15", "20"))
        _, text = change(SIDES, lambda p: p[0]["body"][1]["body"][2]["args"][0]["args"].__setitem__(1, 5))
        self.assertEqual(text, SIDES.replace("score > 2", "score > 5"))
        _, text = change(WHOLE, lambda p: p[0]["body"][1]["args"].__setitem__(0, 440))
        self.assertEqual(text, WHOLE.replace("330, .15", "440, 0.15"))

    def test_every_edit_leaves_the_other_lines_alone(self):
        lessons = {**OWN, "events": EVENTS, "sides": SIDES, "whole": WHOLE}
        for name, source in lessons.items():
            self.assertEqual(keeps(source), name not in TOLD, name)
            for first, last, program in every_edit(source):
                text = edited(program, source)
                lines = text.split("\n")
                lost = [line for i, line in enumerate(source.split("\n"), 1)
                        if line not in lines and not first <= i <= last]
                if name == "one name" and "tick_2" in text:     # a variable called tick needs that name
                    lost = [line for line in lost if "tick" not in line]
                with self.subTest(name, first=first, text=text):
                    same = [stack.replace("tick_2", "tick") for stack in meaning(text)]
                    self.assertEqual(sorted(same), sorted(meaning(edited(program, ""))))
                    self.assertEqual(comments(text), comments(source))
                    self.assertTrue(name in TOLD or not lost, lost)

    def test_any_step_or_value_can_be_taken_out(self):
        for name, source in {**OWN, "events": EVENTS, "sides": SIDES, "whole": WHOLE}.items():
            for program in every_cut(source):
                back = respond(dict(method="convert", program=program, previous=source))
                with self.subTest(name, text=back["source"]):
                    self.assertEqual(comments(back["source"]), comments(source))
                    self.assertTrue(respond(dict(method="wrap", source=back["source"]))["source"])
                    try:
                        wanted = meaning(to_python(program))
                    except ValueError as error:     # Studio wrote it all anew, and names the step that is wrong
                        self.assertFalse(back["keeps"])
                        self.assertTrue(str(error))
                    else:
                        same = [stack.replace("max_2", "max") for stack in meaning(back["source"])]
                        self.assertEqual(same, [stack.replace("max_2", "max") for stack in wanted])

    def test_new_and_removed_steps(self):
        _, text = change(EVENTS, lambda p: p[0]["body"][0]["body"].insert(1, BEEP))
        self.assertEqual(text, EVENTS.replace('led("green")\n', 'led("green")\n        robot.beep(700, 0.1)\n'))
        _, text = change(EVENTS, lambda p: p[1]["body"].clear())
        self.assertEqual(text, EVENTS.replace("robot.beep(1000, 1)", "pass"))
        _, text = change(EVENTS, lambda p: p.append({"op": "when_touch", "args": [2, "pressed"], "body": [BEEP]}))
        self.assertEqual(text, EVENTS + '\nwith robot.when_touch(2, "pressed"):\n    robot.beep(700, 0.1)\n')

    def test_blocks_give_plain_python_without_a_frame(self):
        start = {"op": "start", "args": [], "body": [BEEP]}
        hop = {"op": "define", "args": ["hop", ""], "body": []}
        self.assertEqual(edited([start], ""), "robot.beep(700, 0.1)\n")
        self.assertEqual(edited([start], "pass"), "robot.beep(700, 0.1)")
        self.assertEqual(edited([start, hop], ""), "def hop():\n    pass\n\n\nrobot.beep(700, 0.1)\n")
        self.assertIn("lesson.run()", to_python([start]))

    def test_any_change_means_the_same_as_the_blocks(self):
        pick = random.Random(7)
        for name, source in {**PROGRAMS, "events": EVENTS, "sides": SIDES, "whole": WHOLE}.items():
            for _ in range(25):
                program = json.loads(json.dumps(from_python(source)))
                body = pick.choice(list(bodies(program)))
                at = pick.randrange(len(body) + 1)
                if pick.random() < .4 and body:
                    del body[at % len(body)]
                else:
                    body.insert(at, BEEP)
                try:
                    validate(program)
                    wanted = meaning(to_python(program))
                except ValueError:
                    continue        # not a program that Python can say
                with self.subTest(name):
                    text = edited(program, source)
                    self.assertEqual(meaning(text), wanted)
                    self.assertEqual(comments(text), comments(source))

    def test_a_saved_file_has_the_frame_and_opens_without_it(self):
        words = 'robot.write("""a\n  b""", 1)\nrobot.wait(1)\n'
        for source in (EVENTS, SIDES, words):
            file = wrap(source)
            self.assertTrue(file.startswith(HEAD) and file.endswith(TAIL))
            self.assertEqual(meaning(file), meaning(source))
            self.assertEqual(unwrap(file), source)
            self.assertEqual(unwrap(file.replace("\n", "\r\n")), source)
        for source in (WHOLE, "robot.beep(", "", "from math import *\nrobot.wait(sqrt(4))\n"):
            self.assertEqual(wrap(source), source)
            self.assertEqual(unwrap(source), source)


if __name__ == "__main__":
    unittest.main()
