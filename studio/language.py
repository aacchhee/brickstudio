"""Convert lesson programs to Python for the editor and for exported files."""

from textwrap import dedent, indent
from unicodedata import normalize

from ev3libs.language import (MAX_SOURCE_CHARS, OPS, Located, SourceProgram, every, parameters,
                              render, suite, tidy, validate)
from ev3libs.language import from_python as parse_python, stacks_of as read_stacks
from ev3libs.reader import BUILTINS, LIST_OPERATIONS, node

from .catalog import BLOCKS, SHARED
from .comments import preserve
from .notes import named
from .reader import MODULES


HEAD = "from studio import classroom, ClassroomRobot\n\n\n@classroom\ndef lesson(robot: ClassroomRobot):\n"
DEFAULT_INPUT = BLOCKS["call"]["args"]["arguments"]
LIST_READERS = {"contains", "find", "total", "lowest", "highest"}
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


def lists_read(steps):
    return {b["args"][-1] for b in steps if b["op"] in LIST_READERS}


def renamed(value, roles, new):
    """A copy with new names. Roles say where a step holds a name of this kind."""
    if not isinstance(value, dict):
        return value
    out = dict(value, args=[renamed(v, roles, new) for v in value["args"]])
    at = roles.get(value["op"])
    if at is not None:
        out["args"][at] = new.get(value["args"][at], value["args"][at])
    for field in ("body", "otherwise"):
        if field in value:
            out[field] = [renamed(b, roles, new) for b in value[field]]
    return out


FUNCTION_NAMES = {"define": 0, "call": 0, "result": 0}
VARIABLE_NAMES = {"set": 0, "change": 0, "variable": 0}
LIST_NAMES = {**{op: next(i for i, v in enumerate(BLOCKS[op]["args"].values()) if str(v).startswith("@"))
                 for op in LIST_OPERATIONS}, **dict.fromkeys(LIST_READERS, -1)}


def clashes(program):
    """New names for those that would mean something else in the text: functions, lists, and inputs by function.

    max(5, 6) must stay the larger of two values when the student has a block called max.
    A list needs a name of its own beside variables and modules, and an input called scores hides the list."""
    steps = list(every(program))
    spelled = {SHARED[b["op"]] for b in steps if b["op"] in SHARED}
    inputs = {b["args"][0]: parameters(b["args"][1]) for b in program if b["op"] == "define"}
    taken = {*BUILTINS, *MODULES, *inputs, *(p for ps in inputs.values() for p in ps),
             *(normalize("NFKC", v) for b in steps for v in b["args"] if isinstance(v, str))}

    def fresh(names):
        new = {}
        for name in sorted(names):
            number, start = 2, normalize("NFKC", name)[:28]
            while f"{start}_{number}" in taken:
                number += 1
            new[name] = f"{start}_{number}"
            taken.add(new[name])
        return new

    variables = {normalize("NFKC", b["args"][0]) for stack in program for b in every([stack])
                 if b["op"] in VARIABLE_NAMES
                 and not (stack["op"] == "define" and b["args"][0] in inputs[stack["args"][0]])}
    lists = {b["args"][LIST_NAMES[b["op"]]] for b in steps if b["op"] in LIST_NAMES}

    # Python reads a name in its composed form, but not the text in robot.append(1, 'name').
    def composed(names):
        return {name: normalize("NFKC", name) for name in names if normalize("NFKC", name) != name}

    double = {name for name in lists if normalize("NFKC", name) in variables
              or name in composed(lists) and normalize("NFKC", name) in lists}
    return ({**composed(inputs), **fresh(spelled & set(inputs))},
            {**composed(lists), **fresh(double | lists_read(steps) & set(MODULES))},
            {b["args"][0]: hidden for b in program if b["op"] == "define"
             and (hidden := fresh(lists_read(every(b["body"])) & set(inputs[b["args"][0]])))})


def distinct(program, new):
    """The same steps with the new names."""
    functions, lists, inputs = new
    out = []
    for stack in program:
        hidden = inputs.get(stack["args"][0]) if stack["op"] == "define" else None
        if hidden:
            stack = renamed(stack, VARIABLE_NAMES, hidden)
            stack["args"][1] = ", ".join(hidden.get(p, p) for p in parameters(stack["args"][1]))
        for roles, names in ((FUNCTION_NAMES, functions), (LIST_NAMES, lists)):
            if names:
                stack = renamed(stack, roles, names)
        out.append(stack)
    return out


def prepared(program):
    """The steps that the text spells out, with the same meaning as the blocks."""
    return with_lists(distinct(program, clashes(program)))


def with_lists(stacks):
    """Python must make a list before it can add it up or look in it. Blocks need not."""
    steps = list(every(stacks))
    made = {name for b in steps if b["op"] in LIST_OPERATIONS
            for name, default in zip(b["args"], BLOCKS[b["op"]]["args"].values()) if str(default).startswith("@")}
    read = lists_read(steps)
    empty = [node("delete_all", name) for name in sorted(read - made)]
    if not empty:
        return stacks
    start = next((s for s in stacks if s["op"] == "start"), None)
    if start is None:
        return [node("start", body=empty), *stacks]
    return [dict(s, body=empty + s["body"]) if s is start else s for s in stacks]


def positions(steps):
    """x.index(v) + 1 is the position itself, because lists in blocks count from 1."""
    def value(v):
        if not isinstance(v, dict):
            return v
        v["args"] = list(map(value, v["args"]))
        if v["op"] == "plus" and v["args"][1] == 1 and isinstance(v["args"][0], dict) and v["args"][0]["op"] == "minus":
            found, one = v["args"][0]["args"]
            if one == 1 and isinstance(found, dict) and found["op"] == "find":
                return found
        return v

    for step in steps:
        value(step)
        positions(step.get("body", ()))
        positions(step.get("otherwise", ()))
    return steps


def to_python(program, previous=None, bare=False):
    """The lesson as a file for any Python editor. Bare text is what Brick Studio shows."""
    validate(program)
    source = getattr(program, "source", "")
    stacks = natural(named(prepared(program)))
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
    return SourceProgram(positions(named(parse_python(source, wrapper_module="studio"))), source)


def stacks_of(source, issues=None):
    return positions(named(read_stacks(source, issues, wrapper_module="studio")))
