"""Convert lesson programs to Python for the editor and for exported files."""

from textwrap import dedent, indent

from ev3libs.language import (MAX_SOURCE_CHARS, OPS, Located, SourceProgram, every, parameters,
                              render, suite, tidy, validate)
from ev3libs.language import from_python as parse_python, stacks_of as read_stacks
from ev3libs.reader import BUILTINS, node

from .catalog import BLOCKS, SHARED
from .comments import preserve
from .notes import named


HEAD = "from studio import classroom, ClassroomRobot\n\n\n@classroom\ndef lesson(robot: ClassroomRobot):\n"
DEFAULT_INPUT = BLOCKS["call"]["args"]["arguments"]
TAIL = '\n\n\nif __name__ == "__main__":\n    lesson.run()\n'


def python_only(program):
    """The steps that blocks cannot show."""
    return [b for b in every(program) if b["op"] not in BLOCKS and b["op"] not in SHARED]


def natural(program, steps=None):
    """Rewrite block habits as a student would write them: f(1, 2), for i in range(3), global score.

    With steps, rewrite only those steps of the program."""
    known = {b["args"][0]: parameters(b["args"][1]) for b in program if b["op"] == "define"}
    names = {b["args"][0] for b in every(program) if b["op"] in ("set", "change", "variable")}
    own = {name for ps in known.values() for name in ps}
    callable_ = {f for f in known if f not in names | own and f not in BUILTINS and f not in BLOCKS
                 and f != "lesson"}

    def value(v):
        return dict(v, args=list(map(value, v["args"]))) if isinstance(v, dict) and v["op"] != "result" else (
            applied(v) if isinstance(v, dict) else v)

    def applied(b):
        name, packed = b["args"]
        wanted, values = known.get(name), [packed]
        while isinstance(values[-1], dict) and values[-1]["op"] == "args":
            values[-1:] = values[-1]["args"]
        if name in callable_ and (len(wanted) == len(values) or not wanted and packed in ("", DEFAULT_INPUT)):
            return {"op": "apply", "args": [name, *(map(value, values) if wanted else ())]}
        return {"op": b["op"], "args": [name, value(packed)]}

    def body(blocks):
        out = []
        for b in blocks:
            new = applied(b) if b["op"] == "call" else dict(b, args=list(map(value, b["args"])))
            for field in ("body", "otherwise"):
                if field in b:
                    new[field] = body(b[field])
            before = out[-1] if out else None
            counted = before and new["op"] == "repeat" and before["op"] == "set" and counting(before, new)
            if counted:
                out[-1] = counted
            else:
                out.append(new)
        return out

    if steps is not None:
        return body(steps)
    out = []
    for stack in program:
        new = dict(stack, body=body(stack["body"]), args=list(map(value, stack["args"])))
        if stack["op"] == "define":
            elsewhere = {b["args"][0] for b in every([s for s in program if s is not stack])
                         if b["op"] in ("set", "change", "variable")}
            shared = sorted({b["args"][0] for b in every(stack["body"]) if b["op"] in ("set", "change")}
                            & elsewhere - set(known[stack["args"][0]]))
            if shared:
                new["body"].insert(0, {"op": "global", "args": [], "names": shared})
        out.append(new)
    return out


def counting(before, loop):
    """i = -1, repeat 3 { i += 1 … } is for i in range(3)."""
    name, first = before["args"]
    times, inside = loop["args"][0], loop["body"]
    if not inside or inside[0]["op"] != "change" or inside[0]["args"][0] != name:
        return None
    step = inside[0]["args"][1]
    if type(first) is not int or type(step) is not int or step == 0 or any(
            b["op"] in ("set", "change", "count") and b["args"][0] == name for b in every(inside[1:])):
        return None
    start = first + step
    if type(times) is int and times > 0:
        stop = start + times * step
    elif isinstance(times, dict) and start == 0 and step == 1 and not any(
            b["op"] == "variable" and b["args"][0] == name for b in every([times])):
        stop = times
    else:
        return None
    return {"op": "count", "args": [name, start, stop, step], "body": inside[1:]}


def to_python(program, previous=None, bare=False):
    """The lesson as a file for any Python editor. Bare text is what Brick Studio shows."""
    validate(program)
    source = getattr(program, "source", "")
    stacks = natural(named(program))
    starts = [s for s in stacks if s["op"] == "start"]
    if len(stacks) == 1 and starts:
        text = suite(stacks[0]["body"])
    elif bare and len(starts) == 1 and all(s["op"] in ("start", "define") for s in stacks):
        # A program with functions reads like any Python file: the functions first.
        text = "\n\n\n".join(indent(render(s), "    ") for s in stacks if s["op"] == "define")
        text += "\n\n\n" + suite(starts[0]["body"])
    else:
        text = "\n\n".join(map(suite, ([s] for s in stacks))) if bare else suite(stacks)
    text = tidy(dedent(text)) + "\n" if bare else HEAD + text + TAIL
    return preserve(previous if previous is not None else source, text)


def from_python(source):
    return SourceProgram(named(parse_python(source, wrapper_module="studio")), source)


def stacks_of(source, issues=None):
    return named(read_stacks(source, issues, wrapper_module="studio"))
